// Builds the DETAILED notifications (route, goods, load, vehicle, driver, pickup time, rate, who did it, why)
// and decides who must receive them. Every function here is safe: it never throws into a request.
const { pool } = require("../config/db");
const { notify } = require("./events");

const IST = "Asia/Kolkata";
const fmtDT = (d) => {
  if (!d) return "";
  const x = new Date(d);
  if (isNaN(x)) return "";
  return x.toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
};
const fmtDate = (d) => {
  if (!d) return "";
  const x = new Date(d);
  return isNaN(x) ? "" : x.toLocaleDateString("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric" });
};
const money = (n) => (n == null || n === "" || Number(n) === 0 ? "" : "₹" + Number(n).toLocaleString("en-IN"));
const qty = (n, u) => (n == null || n === "" || Number(n) === 0 ? "" : `${Number(n)} ${String(u || "").toLowerCase()}`.trim());
const nice = (s) => String(s || "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const join = (arr, sep = " · ") => arr.filter(Boolean).join(sep);
const uniq = (arr) => [...new Set(arr.filter(Boolean))];
const reasonLine = (r) => (r && String(r).trim() ? ` Reason: ${String(r).trim().slice(0, 200)}.` : "");

const FREIGHT_COLS = `f.id AS freight_pk, f.freight_id AS freight_number, f.goods_type, f.required_capacity, f.capacity_unit,
  f.vehicle_type, f.pickup_start, f.rate, f.source_freight_id, f.company_id AS freight_company_id,
  CONCAT_WS(' to ', NULLIF(COALESCE(NULLIF(sl.city,''), sl.location_name),''), NULLIF(COALESCE(NULLIF(dl.city,''), dl.location_name),'')) AS route,
  co.company_name, co.owner_user_id`;
const FREIGHT_JOINS = `JOIN freights f ON f.id = X.freight_id
  JOIN companies co ON co.id = f.company_id
  LEFT JOIN locations sl ON sl.id = f.source_location_id
  LEFT JOIN locations dl ON dl.id = f.destination_location_id`;

const details = (c) => join([
  c.goods_type, qty(c.required_capacity, c.capacity_unit), c.vehicle_type && nice(c.vehicle_type),
  c.pickup_start && `Pickup ${fmtDT(c.pickup_start)}`, c.rate && money(c.rate) && `Rate ${money(c.rate)}`,
]);

async function one(sql, params) { const [r] = await pool.query(sql, params); return r[0]; }

async function actorOf(actorId) {
  if (!actorId) return { name: "someone", role: "" };
  const u = await one("SELECT CONCAT_WS(' ', first_name, last_name) AS name, role FROM users WHERE id = ?", [actorId]);
  return { name: (u && u.name) || "someone", role: u?.role || "" };
}

async function assignmentCtx(id) {
  return one(
    `SELECT a.id, a.status, a.rejection_reason, a.freight_id,
            du.id AS driver_user_id, CONCAT_WS(' ', du.first_name, du.last_name) AS driver_name, v.vehicle_number, ${FREIGHT_COLS}
     FROM assignments a ${FREIGHT_JOINS.replace("X.", "a.")}
     JOIN drivers d ON d.id = a.driver_id JOIN users du ON du.id = d.user_id
     LEFT JOIN vehicles v ON v.id = a.vehicle_id
     WHERE a.id = ?`, [id]);
}

async function tripCtx(id) {
  return one(
    `SELECT t.id, t.status, t.assignment_id, t.freight_id, t.notes,
            du.id AS driver_user_id, CONCAT_WS(' ', du.first_name, du.last_name) AS driver_name, v.vehicle_number, ${FREIGHT_COLS}
     FROM trips t ${FREIGHT_JOINS.replace("X.", "t.")}
     JOIN drivers d ON d.id = t.driver_id JOIN users du ON du.id = d.user_id
     LEFT JOIN vehicles v ON v.id = t.vehicle_id
     WHERE t.id = ?`, [id]);
}

// The broker who owns the ORIGINAL load (when a transporter took a broker's load)
async function brokerOf(c) {
  if (!c.source_freight_id) return null;
  return one(
    `SELECT co.owner_user_id AS user_id, co.company_name FROM freights pf JOIN companies co ON co.id = pf.company_id WHERE pf.id = ?`,
    [c.source_freight_id]);
}

function baseVars(c, extra = {}) {
  return {
    freight: c.freight_number, route: c.route || "pickup to drop", details: details(c) || "See the load for details",
    company: c.company_name, driver: c.driver_name || "Driver", vehicle: c.vehicle_number || "vehicle",
    pickup: fmtDT(c.pickup_start), ...extra,
  };
}

// Who gets it: driver, transporter (load owner) and the broker, never the person who did the action.
// Admins also hear about every change (they supervise everything). Set NOTIFY_ADMINS=off to stop that.
async function adminIds() {
  if (String(process.env.NOTIFY_ADMINS || "").toLowerCase() === "off") return [];
  try { return await admins(); } catch { return []; }
}
async function parties(c, actorId, { driver = true, owner = true, broker = true, admin = true } = {}) {
  const ids = [];
  if (driver) ids.push(c.driver_user_id);
  if (owner) ids.push(c.owner_user_id);
  if (broker) { const b = await brokerOf(c); if (b) ids.push(b.user_id); }
  if (admin) ids.push(...(await adminIds()));
  return uniq(ids).filter((u) => u && u !== actorId);
}

// ---------- ASSIGNMENTS ----------
const ASSIGNMENT_KEY = {
  OFFERED: "ASSIGNMENT_OFFERED", REQUESTED: "ASSIGNMENT_REQUESTED", ACCEPTED: "ASSIGNMENT_ACCEPTED", ASSIGNED: "ASSIGNMENT_ASSIGNED",
  REJECTED: "ASSIGNMENT_REJECTED", CANCELLED: "ASSIGNMENT_CANCELLED", COMPLETED: "ASSIGNMENT_COMPLETED",
};

async function notifyAssignment(id, actorId, reason) {
  try {
    const a = await assignmentCtx(id); if (!a) return;
    const act = await actorOf(actorId);
    const st = a.status;
    const key = ASSIGNMENT_KEY[st] || "ASSIGNMENT_STATUS";
    let to;
    if (st === "OFFERED") to = [a.driver_user_id];
    else if (st === "REQUESTED" || st === "ACCEPTED") to = [a.owner_user_id];
    else if (st === "REJECTED") to = [a.owner_user_id, ...(act.role === "DRIVER" ? [] : [a.driver_user_id])];
    else to = await parties(a, null);                       // ASSIGNED / CANCELLED / COMPLETED: everyone
    to = uniq(to).filter((u) => u !== actorId);
    const vars = baseVars(a, { by: act.name, status: nice(st), reason_line: reasonLine(reason || a.rejection_reason) });
    for (const u of to) await notify(u, key, vars, { type: "ASSIGNMENT", id: a.id });
  } catch (e) { console.warn("notifyAssignment failed:", e.message); }
}

// ---------- TRIPS ----------
async function notifyTrip(id, actorId, reason) {
  try {
    const t = await tripCtx(id); if (!t) return;
    const act = await actorOf(actorId);
    const key = `TRIP_${t.status}`;
    const known = ["TRIP_ASSIGNED", "TRIP_PICKUP_STARTED", "TRIP_PICKED_UP", "TRIP_IN_TRANSIT", "TRIP_DELIVERED", "TRIP_CLOSED", "TRIP_CANCELLED"];
    const k = known.includes(key) ? key : "TRIP_STATUS";
    // a newly created trip is only news for the driver; every other step is news for all the other people
    const to = t.status === "ASSIGNED" ? [t.driver_user_id].filter((u) => u !== actorId) : await parties(t, actorId);
    const vars = baseVars(t, { by: act.name, status: nice(t.status), reason_line: reasonLine(reason || t.notes) });
    for (const u of to) await notify(u, k, vars, { type: "TRIP", id: t.id });
  } catch (e) { console.warn("notifyTrip failed:", e.message); }
}

async function notifyPod(id, actorId) {
  try {
    const t = await tripCtx(id); if (!t) return;
    const to = await parties(t, actorId, { driver: false });
    for (const u of to) await notify(u, "POD_UPLOADED", baseVars(t), { type: "TRIP", id: t.id });
  } catch (e) { console.warn("notifyPod failed:", e.message); }
}

// ---------- FREIGHT ----------
async function freightCtx(id) {
  return one(
    `SELECT f.status, ${FREIGHT_COLS.replace(/ f\.id AS freight_pk,/, " f.id AS freight_pk,")}
     FROM freights f JOIN companies co ON co.id = f.company_id
     LEFT JOIN locations sl ON sl.id = f.source_location_id LEFT JOIN locations dl ON dl.id = f.destination_location_id
     WHERE f.id = ?`, [id]);
}

async function notifyFreightPublished(f, actorId) {
  try {
    const vars = baseVars(f);
    // 1) verified, available drivers of this company whose vehicle fits
    const [drivers] = await pool.query(
      `SELECT DISTINCT d.user_id FROM drivers d
       JOIN vehicles v ON v.company_id = d.company_id AND (v.driver_id = d.id OR v.driver_id IS NULL)
       WHERE d.company_id = ? AND d.is_active = 1 AND d.verification_status = 'VERIFIED' AND d.availability_status = 'AVAILABLE'
         AND v.is_active = 1 AND v.verification_status = 'VERIFIED' AND v.status = 'ACTIVE_AVAILABLE' AND v.vehicle_type = ?`,
      [f.freight_company_id, f.vehicle_type]);
    for (const d of drivers) if (d.user_id !== actorId) await notify(d.user_id, "FREIGHT_MATCH", vars, { type: "FREIGHT", id: f.freight_pk });
    // 2) transporters linked with this broker/vendor see it under "Vendor loads"
    const [tr] = await pool.query(
      `SELECT DISTINCT tc.owner_user_id AS uid FROM vendor_relationships vr JOIN companies tc ON tc.id = vr.transporter_company_id
       WHERE vr.vendor_company_id = ? AND vr.status = 'ACTIVE'`, [f.freight_company_id]);
    for (const r of tr) if (r.uid !== actorId && r.uid !== f.owner_user_id) await notify(r.uid, "VENDOR_LOAD", vars, { type: "FREIGHT", id: f.freight_pk });
  } catch (e) { console.warn("notifyFreightPublished failed:", e.message); }
}

async function notifyFreightCancelled(f, actorId, reason) {
  try {
    const act = await actorOf(actorId);
    const [asg] = await pool.query(
      `SELECT du.id AS uid FROM assignments a JOIN drivers d ON d.id = a.driver_id JOIN users du ON du.id = d.user_id
       WHERE a.freight_id = ? AND a.status IN ('OFFERED','REQUESTED','ACCEPTED','ASSIGNED')`, [f.freight_pk]);
    const to = asg.map((r) => r.uid);
    to.push(f.owner_user_id);
    const b = await brokerOf(f); if (b) to.push(b.user_id);
    to.push(...(await adminIds()));
    const vars = baseVars(f, { by: act.name, reason_line: reasonLine(reason) });
    for (const u of uniq(to).filter((x) => x !== actorId)) await notify(u, "CANCELLATION", vars, { type: "FREIGHT", id: f.freight_pk });
  } catch (e) { console.warn("notifyFreightCancelled failed:", e.message); }
}

// A transporter took a broker's load: tell the broker who took it and with which driver/vehicle
async function notifyVendorTaken(assignmentId, parentFreightId, actorId) {
  try {
    const a = await assignmentCtx(assignmentId); if (!a) return;
    const p = await one(`SELECT co.owner_user_id AS uid FROM freights pf JOIN companies co ON co.id = pf.company_id WHERE pf.id = ?`, [parentFreightId]);
    const tc = await one(`SELECT co.company_name FROM freights cf JOIN companies co ON co.id = cf.company_id WHERE cf.id = ?`, [a.freight_id]);
    if (!p || p.uid === actorId) return;
    await notify(p.uid, "VENDOR_LOAD_TAKEN", baseVars(a, { company: tc?.company_name || "A transporter" }), { type: "FREIGHT", id: parentFreightId });
  } catch (e) { console.warn("notifyVendorTaken failed:", e.message); }
}

// ---------- ADMIN: things that need verification ----------
async function admins() {
  const [r] = await pool.query("SELECT id FROM users WHERE role = 'ADMIN' AND is_active = 1 LIMIT 30");
  return r.map((x) => x.id);
}

async function notifyVerificationRequest(kind, id, actorId) {
  try {
    let entity, summary, ref;
    if (kind === "companies") {
      const c = await one(`SELECT c.company_name, c.company_type, c.city, c.state, c.gst_number, c.phone, CONCAT_WS(' ', u.first_name, u.last_name) AS owner, u.mobile
                           FROM companies c LEFT JOIN users u ON u.id = c.owner_user_id WHERE c.id = ?`, [id]);
      if (!c) return;
      entity = "company"; ref = "COMPANY";
      summary = join([`${c.company_name} (${nice(c.company_type)})`, join([c.city, c.state], ", "), c.gst_number && `GST ${c.gst_number}`, `Owner ${c.owner || "-"}${c.mobile ? " " + c.mobile : ""}`]) + ". Please verify.";
    } else if (kind === "drivers") {
      const d = await one(`SELECT CONCAT_WS(' ', u.first_name, u.last_name) AS name, u.mobile, d.license_number, d.license_expiry, co.company_name
                           FROM drivers d JOIN users u ON u.id = d.user_id LEFT JOIN companies co ON co.id = d.company_id WHERE d.id = ?`, [id]);
      if (!d) return;
      entity = "driver"; ref = "DRIVER";
      summary = join([`${d.name} (${d.mobile})`, d.company_name && `of ${d.company_name}`, d.license_number && `Licence ${d.license_number}`, d.license_expiry && `valid till ${fmtDate(d.license_expiry)}`]) + ". Please verify.";
    } else {
      const v = await one(`SELECT v.vehicle_number, v.vehicle_type, v.capacity, v.capacity_unit, co.company_name FROM vehicles v LEFT JOIN companies co ON co.id = v.company_id WHERE v.id = ?`, [id]);
      if (!v) return;
      entity = "vehicle"; ref = "VEHICLE";
      summary = join([v.vehicle_number, nice(v.vehicle_type), qty(v.capacity, v.capacity_unit), v.company_name && `of ${v.company_name}`]) + ". Please verify.";
    }
    for (const a of await admins()) if (a !== actorId) await notify(a, "VERIFICATION_REQUEST", { entity, summary }, { type: ref, id });
  } catch (e) { console.warn("notifyVerificationRequest failed:", e.message); }
}

// Admin verified / rejected something: tell its owner with the name and the reason
async function notifyVerificationResult(kind, id, reason) {
  try {
    const sql = kind === "drivers"
      ? "SELECT u.id AS uid, d.verification_status AS s, CONCAT_WS(' ', u.first_name, u.last_name) AS name FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.id = ?"
      : kind === "vehicles"
        ? "SELECT c.owner_user_id AS uid, v.verification_status AS s, v.vehicle_number AS name FROM vehicles v JOIN companies c ON c.id = v.company_id WHERE v.id = ?"
        : "SELECT owner_user_id AS uid, verification_status AS s, company_name AS name FROM companies WHERE id = ?";
    const r = await one(sql, [id]); if (!r) return;
    const entity = kind === "companies" ? "company" : kind.replace(/s$/, "");
    const vars = { entity, entity_title: nice(entity), status: String(r.s || "").toLowerCase(), name: r.name, reason_line: reasonLine(reason) };
    await notify(r.uid, "VERIFICATION", vars, { type: entity.toUpperCase(), id });
    // a driver's transporter also wants to know that the driver is approved
    if (kind === "drivers") {
      const o = await one("SELECT c.owner_user_id AS uid FROM drivers d JOIN companies c ON c.id = d.company_id WHERE d.id = ?", [id]);
      if (o && o.uid && o.uid !== r.uid) await notify(o.uid, "VERIFICATION", vars, { type: "DRIVER", id });
    }
  } catch (e) { console.warn("notifyVerificationResult failed:", e.message); }
}

async function notifyDocumentUploaded(body, actorId) {
  try {
    const act = await actorOf(actorId);
    if (act.role === "ADMIN") return;
    const d = body?.data || body?.document || body || {};
    const summary = join([nice(d.document_type || "Document"), d.entity_type && `for ${nice(d.entity_type)}`, d.document_number && `No. ${d.document_number}`, d.expiry_date && `expires ${fmtDate(d.expiry_date)}`, `uploaded by ${act.name}`]) + ".";
    for (const a of await admins()) if (a !== actorId) await notify(a, "DOCUMENT_UPLOADED", { doc: nice(d.document_type || "Document"), summary }, { type: "DOCUMENT", id: d.id });
  } catch (e) { console.warn("notifyDocumentUploaded failed:", e.message); }
}

async function notifyVendorLinked(reqBody, actorId) {
  try {
    const vendorId = reqBody?.vendor_company_id; if (!vendorId) return;
    const v = await one("SELECT owner_user_id AS uid FROM companies WHERE id = ?", [vendorId]);
    const act = await actorOf(actorId);
    const tc = reqBody.transporter_company_id
      ? await one("SELECT company_name FROM companies WHERE id = ?", [reqBody.transporter_company_id])
      : await one("SELECT company_name FROM companies WHERE owner_user_id = ? LIMIT 1", [actorId]);
    if (v && v.uid && v.uid !== actorId) await notify(v.uid, "VENDOR_LINKED", { company: tc?.company_name || act.name }, { type: "COMPANY", id: vendorId });
  } catch (e) { console.warn("notifyVendorLinked failed:", e.message); }
}

module.exports = {
  notifyAssignment, notifyTrip, notifyPod, notifyFreightPublished, notifyFreightCancelled, notifyVendorTaken,
  notifyVerificationRequest, notifyVerificationResult, notifyDocumentUploaded, notifyVendorLinked,
  freightCtx, assignmentCtx, tripCtx, baseVars, fmtDT, fmtDate, nice, details,
};
