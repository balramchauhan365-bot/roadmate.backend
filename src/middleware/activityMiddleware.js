// Records audit logs and sends in-app notifications for every successful write.
// Runs after the response is sent, so it can never break or slow a request.
const { pool } = require("../config/db");
const { notify, audit, syncParentFreight } = require("../utils/events");

const UUID = "([0-9a-fA-F-]{36})";
const route = (re) => (url) => url.match(re);
const R = {
  freightCreate: route(/^\/freights\/?$/),
  freightAction: route(new RegExp(`^/freights/${UUID}/(publish|cancel|status)$`)),
  freightPut: route(new RegExp(`^/freights/${UUID}/?$`)),
  assignCreate: route(/^\/assignments\/?$/),
  assignAction: route(new RegExp(`^/assignments/${UUID}/(accept|reject|cancel|status)$`)),
  tripCreate: route(/^\/trips\/?$/),
  tripAction: route(new RegExp(`^/trips/${UUID}/(status|pickup-start|picked-up|in-transit|delivered|close|cancel)$`)),
  tripPod: route(new RegExp(`^/trips/${UUID}/pod$`)),
  bilty: route(new RegExp(`^/bilties(?:/${UUID})?(?:/status)?/?$`)),
  verify: route(new RegExp(`^/(?:admin/)?(drivers|vehicles|companies)/${UUID}/(verify|verification)$`)),
};

async function assignmentCtx(id) {
  const [r] = await pool.query(
    `SELECT a.id, a.status, a.freight_id, du.id AS driver_user_id, co.owner_user_id, f.freight_id AS freight_number,
            CONCAT(COALESCE(sl.city,''),' to ',COALESCE(dl.city,'')) AS route
     FROM assignments a
     JOIN freights f ON f.id = a.freight_id
     JOIN companies co ON co.id = f.company_id
     JOIN drivers d ON d.id = a.driver_id
     JOIN users du ON du.id = d.user_id
     LEFT JOIN locations sl ON sl.id = f.source_location_id
     LEFT JOIN locations dl ON dl.id = f.destination_location_id
     WHERE a.id = ?`, [id]);
  return r[0];
}

async function tripCtx(id) {
  const [r] = await pool.query(
    `SELECT t.id, t.status, du.id AS driver_user_id, co.owner_user_id, f.freight_id AS freight_number, f.id AS freight_pk
     FROM trips t
     JOIN freights f ON f.id = t.freight_id
     JOIN companies co ON co.id = f.company_id
     JOIN drivers d ON d.id = t.driver_id
     JOIN users du ON du.id = d.user_id
     WHERE t.id = ?`, [id]);
  return r[0];
}

async function handle(req, body, url) {
  const actor = req.user?.id;
  let m;

  if ((m = R.freightCreate(url)) && req.method === "POST") {
    const id = body?.data?.id || body?.freight?.id || body?.id;
    return audit(req, "FREIGHT_CREATED", "FREIGHT", id, { freight_id: body?.data?.freight_id });
  }

  if ((m = R.freightAction(url))) {
    const [, id, act] = m;
    const [rows] = await pool.query(
      `SELECT f.id, f.freight_id, f.status, f.company_id, f.vehicle_type, f.required_capacity,
              CONCAT(COALESCE(sl.city,''),' to ',COALESCE(dl.city,'')) AS route
       FROM freights f LEFT JOIN locations sl ON sl.id=f.source_location_id LEFT JOIN locations dl ON dl.id=f.destination_location_id
       WHERE f.id = ?`, [id]);
    const f = rows[0]; if (!f) return;
    await audit(req, "FREIGHT_" + (act === "status" ? "STATUS_" + f.status : act.toUpperCase()), "FREIGHT", id, { status: f.status });
    if (act === "publish") {
      // notify verified, available drivers of this company whose vehicle fits
      const [drivers] = await pool.query(
        `SELECT DISTINCT d.user_id FROM drivers d
         JOIN vehicles v ON v.company_id = d.company_id AND (v.driver_id = d.id OR v.driver_id IS NULL)
         WHERE d.company_id = ? AND d.is_active = 1 AND d.verification_status = 'VERIFIED' AND d.availability_status = 'AVAILABLE'
           AND v.is_active = 1 AND v.verification_status = 'VERIFIED' AND v.status = 'ACTIVE_AVAILABLE' AND v.vehicle_type = ?`,
        [f.company_id, f.vehicle_type]);
      for (const d of drivers) await notify(d.user_id, "FREIGHT_MATCH", { route: f.route, vehicle_type: f.vehicle_type }, { type: "FREIGHT", id });
    }
    if (act === "cancel" || f.status === "CANCELLED") {
      const [asg] = await pool.query(
        `SELECT du.id AS uid FROM assignments a JOIN drivers d ON d.id=a.driver_id JOIN users du ON du.id=d.user_id
         WHERE a.freight_id = ?`, [id]);
      for (const a of asg) await notify(a.uid, "CANCELLATION", { freight: f.freight_id }, { type: "FREIGHT", id });
    }
    return;
  }

  if ((m = R.assignCreate(url)) && req.method === "POST") {
    const id = body?.data?.id || body?.assignment?.id || body?.id;
    const a = id && (await assignmentCtx(id));
    if (!a) return;
    // REQUESTED = driver asked, notify the transporter; OFFERED = notify the driver
    if (a.status === "REQUESTED") return notify(a.owner_user_id, "ASSIGNMENT_STATUS", { freight: a.freight_number, status: "REQUESTED" }, { type: "ASSIGNMENT", id });
    return notify(a.driver_user_id, "ASSIGNMENT_OFFERED", { freight: a.freight_number, route: a.route }, { type: "ASSIGNMENT", id });
  }

  if ((m = R.assignAction(url))) {
    const a = await assignmentCtx(m[1]); if (!a) return;
    const target = actor === a.driver_user_id ? a.owner_user_id : a.driver_user_id;
    await notify(target, "ASSIGNMENT_STATUS", { freight: a.freight_number, status: a.status }, { type: "ASSIGNMENT", id: a.id });
    if (a.status === "ASSIGNED") await notify(a.owner_user_id === target ? a.driver_user_id : target, "ASSIGNMENT_STATUS", { freight: a.freight_number, status: a.status }, { type: "ASSIGNMENT", id: a.id });
    return;
  }

  if ((m = R.tripCreate(url)) && req.method === "POST") {
    const id = body?.data?.id || body?.trip?.id || body?.id;
    const t = id && (await tripCtx(id)); if (!t) return;
    await audit(req, "TRIP_CREATED", "TRIP", id, { status: t.status });
    return notify(t.driver_user_id, "TRIP_STATUS", { freight: t.freight_number, status: t.status }, { type: "TRIP", id });
  }

  if ((m = R.tripAction(url))) {
    const t = await tripCtx(m[1]); if (!t) return;
    await audit(req, "TRIP_STATUS_" + t.status, "TRIP", t.id, { status: t.status });
    const target = actor === t.driver_user_id ? t.owner_user_id : t.driver_user_id;
    await notify(target, "TRIP_STATUS", { freight: t.freight_number, status: t.status }, { type: "TRIP", id: t.id });
    if (t.status === "DELIVERED") await notify(t.owner_user_id === target ? t.driver_user_id : t.owner_user_id, "TRIP_STATUS", { freight: t.freight_number, status: "DELIVERED" }, { type: "TRIP", id: t.id });
    return;
  }

  if ((m = R.tripPod(url)) && req.method === "POST") {
    const t = await tripCtx(m[1]); if (!t) return;
    await audit(req, "POD_UPLOADED", "TRIP", t.id);
    return notify(t.owner_user_id, "POD_UPLOADED", { freight: t.freight_number }, { type: "TRIP", id: t.id });
  }

  if ((m = R.bilty(url)) && req.method !== "GET") {
    const id = m[1] || body?.data?.id || body?.bilty?.id || body?.id;
    return audit(req, "BILTY_" + req.method, "BILTY", id, req.method === "DELETE" ? null : { body: req.body });
  }

  if ((m = R.verify(url))) {
    const [, kind, id] = m;
    const sql = kind === "drivers"
      ? "SELECT u.id AS uid, d.verification_status AS s FROM drivers d JOIN users u ON u.id=d.user_id WHERE d.id=?"
      : kind === "vehicles"
        ? "SELECT c.owner_user_id AS uid, v.verification_status AS s FROM vehicles v JOIN companies c ON c.id=v.company_id WHERE v.id=?"
        : "SELECT owner_user_id AS uid, verification_status AS s FROM companies WHERE id=?";
    const [r] = await pool.query(sql, [id]);
    if (r[0]) await notify(r[0].uid, "VERIFICATION", { entity: kind.replace(/s$/, ""), status: r[0].s }, { type: kind.toUpperCase().replace(/S$/, ""), id });
  }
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
