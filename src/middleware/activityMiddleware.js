// Records audit logs and sends in-app notifications for every successful write.
// Runs after the response is sent, so it can never break or slow a request.
const { pool } = require("../config/db");
const { audit, syncParentFreight } = require("../utils/events");
const N = require("../utils/notifyEvents");

const UUID = "([0-9a-fA-F-]{36})";
const route = (re) => (url) => url.match(re);
const R = {
  freightCreate: route(/^\/freights\/?$/),
  freightAction: route(new RegExp(`^/freights/${UUID}/(publish|cancel|status)$`)),
  freightPut: route(new RegExp(`^/freights/${UUID}/?$`)),
  assignCreate: route(/^\/assignments\/(?:request\/?)?$/),
  assignAction: route(new RegExp(`^/assignments/${UUID}/(accept|reject|cancel|status)$`)),
  tripCreate: route(/^\/trips\/?$/),
  tripAction: route(new RegExp(`^/trips/${UUID}/(status|pickup-start|picked-up|in-transit|delivered|close|cancel)$`)),
  tripPod: route(new RegExp(`^/trips/${UUID}/pod$`)),
  bilty: route(new RegExp(`^/bilties(?:/${UUID})?(?:/status)?/?$`)),
  verify: route(new RegExp(`^/(?:admin/)?(drivers|vehicles|companies)/${UUID}/(verify|verification)$`)),
  createEntity: route(/^\/(drivers|vehicles|companies)\/?$/),
  documentCreate: route(/^\/documents\/?$/),
  vendorLink: route(/^\/vendors\/?$/),
};

const pickId = (b) => b?.data?.id || b?.driver?.id || b?.vehicle?.id || b?.company?.id || b?.document?.id || b?.id;
const reasonOf = (req) => req.body?.reason || req.body?.rejection_reason || req.body?.cancel_reason || req.body?.remarks || req.body?.notes || "";

async function handle(req, body, url) {
  const actor = req.user?.id;
  let m;

  if ((m = R.freightCreate(url)) && req.method === "POST") {
    const id = body?.data?.id || body?.freight?.id || body?.id;
    return audit(req, "FREIGHT_CREATED", "FREIGHT", id, { freight_id: body?.data?.freight_id });
  }

  if ((m = R.freightAction(url))) {
    const [, id, act] = m;
    const f = await N.freightCtx(id); if (!f) return;
    await audit(req, "FREIGHT_" + (act === "status" ? "STATUS_" + f.status : act.toUpperCase()), "FREIGHT", id, { status: f.status });
    if (act === "publish") await N.notifyFreightPublished(f, actor);
    if (act === "cancel" || f.status === "CANCELLED") await N.notifyFreightCancelled(f, actor, reasonOf(req));
    return;
  }

  if ((m = R.assignCreate(url)) && req.method === "POST") {
    const id = body?.data?.id || body?.assignment?.id || body?.id;
    return id && N.notifyAssignment(id, actor);       // REQUESTED -> transporter, OFFERED -> driver
  }

  if ((m = R.assignAction(url))) return N.notifyAssignment(m[1], actor, reasonOf(req));

  if ((m = R.tripCreate(url)) && req.method === "POST") {
    const id = body?.data?.id || body?.trip?.id || body?.id;
    if (!id) return;
    await audit(req, "TRIP_CREATED", "TRIP", id, {});
    return N.notifyTrip(id, actor);
  }

  if ((m = R.tripAction(url))) {
    await audit(req, "TRIP_" + m[2].toUpperCase().replace(/-/g, "_"), "TRIP", m[1], {});
    return N.notifyTrip(m[1], actor, reasonOf(req));
  }

  if ((m = R.tripPod(url)) && req.method === "POST") {
    await audit(req, "POD_UPLOADED", "TRIP", m[1]);
    return N.notifyPod(m[1], actor);
  }

  if ((m = R.bilty(url)) && req.method !== "GET") {
    const id = m[1] || body?.data?.id || body?.bilty?.id || body?.id;
    return audit(req, "BILTY_" + req.method, "BILTY", id, req.method === "DELETE" ? null : { body: req.body });
  }

  if ((m = R.verify(url))) return N.notifyVerificationResult(m[1], m[2], reasonOf(req));

  // something new that waits for the admin to verify it
  if ((m = R.createEntity(url)) && req.method === "POST") {
    const id = pickId(body);
    if (id) return N.notifyVerificationRequest(m[1], id, actor);
    return;
  }

  if ((m = R.documentCreate(url)) && req.method === "POST") return N.notifyDocumentUploaded({ ...req.body, ...(body?.data || {}) }, actor);
  if ((m = R.vendorLink(url)) && req.method === "POST") return N.notifyVendorLinked(req.body, actor);
}

// Find the freight touched by this request and mirror its status to a broker's original load
async function syncFor(url) {
  let m, fid;
  if ((m = url.match(new RegExp(`^/freights/${UUID}`)))) fid = m[1];
  else if ((m = url.match(new RegExp(`^/assignments/${UUID}`)))) { const [r] = await pool.query("SELECT freight_id FROM assignments WHERE id = ?", [m[1]]); fid = r[0]?.freight_id; }
  else if ((m = url.match(new RegExp(`^/trips/${UUID}`)))) { const [r] = await pool.query("SELECT freight_id FROM trips WHERE id = ?", [m[1]]); fid = r[0]?.freight_id; }
  if (fid) await syncParentFreight(fid);
}

module.exports = function activity(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  let captured;
  const json = res.json.bind(res);
  res.json = (b) => { captured = b; return json(b); };
  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300 || !req.user) return;
    const url = req.originalUrl.split("?")[0].replace(/^\/api\/v1/, "");
    handle(req, captured, url)
      .then(() => syncFor(url))
      .catch((e) => console.warn("activity failed:", e.message));
  });
  next();
};
