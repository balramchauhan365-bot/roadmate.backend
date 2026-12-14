// Broker/vendor -> transporter load sharing.
// A transporter linked to a broker (vendor relationship) can "take" the broker's published loads.
// The transporter works on its own copy of the freight (own drivers, vehicles, bilty, trips);
// the broker's original load mirrors its status and exposes a limited progress view.
const express = require("express");
const { randomUUID } = require("crypto");
const { pool } = require("../config/db");
const { authenticateToken, authorizeRoles } = require("../middleware/authMiddleware");
const assignmentController = require("../controllers/assignmentController");
const { notify, audit, syncParentFreight } = require("../utils/events");

const router = express.Router();
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error(req.originalUrl, e); res.status(500).json({ success: false, message: e.message }); } };
const fail = (res, code, message) => res.status(code).json({ success: false, message });

async function myCompanyIds(userId) {
  const [c] = await pool.query("SELECT id FROM companies WHERE owner_user_id = ? AND is_active = 1", [userId]);
  return c.map((x) => x.id);
}

// Published loads from linked brokers
router.get("/loads", authenticateToken, authorizeRoles("TRANSPORTER", "ADMIN"), wrap(async (req, res) => {
  const mine = req.user.role === "ADMIN" ? null : await myCompanyIds(req.user.id);
  if (mine && !mine.length) return res.json({ success: true, count: 0, data: [] });
  const [rows] = await pool.query(
    `SELECT f.id, f.freight_id, f.goods_type, f.vehicle_type, f.required_capacity, f.capacity_unit, f.packages,
            f.rate, f.fare, f.pickup_start, f.pickup_end, f.description, f.status,
            sl.city AS source_city, sl.state AS source_state, dl.city AS destination_city, dl.state AS destination_state,
            c.id AS vendor_company_id, c.company_name AS vendor_company_name, vr.transporter_company_id
     FROM vendor_relationships vr
     JOIN freights f ON f.company_id = vr.vendor_company_id AND f.status = 'PUBLISHED' AND f.source_freight_id IS NULL
     JOIN companies c ON c.id = vr.vendor_company_id
     LEFT JOIN locations sl ON sl.id = f.source_location_id
     LEFT JOIN locations dl ON dl.id = f.destination_location_id
     WHERE vr.status = 'ACTIVE' ${mine ? "AND vr.transporter_company_id IN (?)" : ""}
     ORDER BY f.created_at DESC LIMIT 200`, mine ? [mine] : []);
  res.json({ success: true, count: rows.length, data: rows });
}));

// Take a broker load with one of my verified drivers + vehicles
router.post("/loads/:freightId/take", authenticateToken, authorizeRoles("TRANSPORTER"), wrap(async (req, res) => {
  const { driver_id, vehicle_id } = req.body || {};
  if (!driver_id || !vehicle_id) return fail(res, 400, "driver_id and vehicle_id are required");
  const mine = await myCompanyIds(req.user.id);
  const [pr] = await pool.query("SELECT * FROM freights WHERE id = ?", [req.params.freightId]);
  const parent = pr[0];
  if (!parent || parent.source_freight_id) return fail(res, 404, "Load not found");
  const [rel] = await pool.query(
    "SELECT transporter_company_id FROM vendor_relationships WHERE status = 'ACTIVE' AND vendor_company_id = ? AND transporter_company_id IN (?) LIMIT 1",
    [parent.company_id, mine.length ? mine : ["__none__"]]);
  if (!rel[0]) return fail(res, 403, "You are not linked with this broker. Add them under Vendors first.");
  const myCompany = rel[0].transporter_company_id;

  // claim the load atomically so two transporters cannot take it at once
  const [claim] = await pool.query("UPDATE freights SET status = 'OFFERED' WHERE id = ? AND status = 'PUBLISHED'", [parent.id]);
  if (!claim.affectedRows) return fail(res, 409, "This load is no longer available");

  const cloneId = randomUUID();
  const freightNo = `FRG-${Date.now()}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const undo = async () => {
    await pool.query("DELETE FROM freights WHERE id = ?", [cloneId]);
    await pool.query("UPDATE freights SET status = 'PUBLISHED' WHERE id = ?", [parent.id]);
  };
  try {
    await pool.query(
      `INSERT INTO freights (id, freight_id, created_by_user_id, company_id, source_location_id, destination_location_id, pickup_start, pickup_end,
         vehicle_type, required_capacity, capacity_unit, goods_type, packages, rate, fare, source_radius_km, destination_radius_km, status, description, published_at, source_freight_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PUBLISHED', ?, NOW(), ?)`,
      [cloneId, freightNo, req.user.id, myCompany, parent.source_location_id, parent.destination_location_id, parent.pickup_start, parent.pickup_end,
        parent.vehicle_type, parent.required_capacity, parent.capacity_unit, parent.goods_type, parent.packages, parent.rate, parent.fare,
        parent.source_radius_km, parent.destination_radius_km, parent.description, parent.id]);
  } catch (e) { await pool.query("UPDATE freights SET status = 'PUBLISHED' WHERE id = ?", [parent.id]); throw e; }

  // reuse the standard assignment checks (verified driver/vehicle, capacity, conflicts, expiry)
  const out = { code: 200, body: null };
  const fake = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  const inner = Object.create(req);
  inner.body = { freight_id: cloneId, driver_id, vehicle_id };
  inner.params = {};
  await assignmentController.createAssignment(inner, fake);
  if (out.code >= 400) { await undo(); return res.status(out.code).json(out.body); }

  await syncParentFreight(cloneId);
  await audit(req, "VENDOR_LOAD_TAKEN", "FREIGHT", parent.id, { clone: cloneId, driver_id, vehicle_id });
  const [d] = await pool.query("SELECT user_id FROM drivers WHERE id = ?", [driver_id]);
  await notify(d[0]?.user_id, "ASSIGNMENT_OFFERED", { freight: freightNo, route: "" }, { type: "FREIGHT", id: cloneId });
  const [owner] = await pool.query("SELECT owner_user_id FROM companies WHERE id = ?", [parent.company_id]);
  await notify(owner[0]?.owner_user_id, "ASSIGNMENT_STATUS", { freight: parent.freight_id, status: "ACCEPTED_BY_TRANSPORTER" }, { type: "FREIGHT", id: parent.id });
  res.status(201).json({ success: true, message: "Load taken", data: { freight_id: cloneId, freight_number: freightNo, assignment: out.body?.data || out.body } });
}));

// Limited progress view for the broker who owns the original load
router.get("/progress/:freightId", authenticateToken, authorizeRoles("BROKER", "ADMIN", "TRANSPORTER"), wrap(async (req, res) => {
  const [pr] = await pool.query(
    `SELECT f.id, f.freight_id, f.status, f.company_id, co.owner_user_id FROM freights f JOIN companies co ON co.id = f.company_id WHERE f.id = ?`, [req.params.freightId]);
  const p = pr[0];
  if (!p) return fail(res, 404, "Load not found");
  if (req.user.role !== "ADMIN" && p.owner_user_id !== req.user.id) return fail(res, 403, "You do not have access to this load");
  const [cl] = await pool.query(
    `SELECT f.id, f.status AS freight_status, tc.company_name AS transporter_name,
            a.status AS assignment_status, du.first_name AS driver_first_name, du.last_name AS driver_last_name,
            v.vehicle_number, t.status AS trip_status, t.pickup_started_at, t.picked_up_at, t.in_transit_at, t.delivered_at, t.closed_at
     FROM freights f JOIN companies tc ON tc.id = f.company_id
     LEFT JOIN assignments a ON a.freight_id = f.id AND a.status NOT IN ('REJECTED','CANCELLED')
     LEFT JOIN drivers d ON d.id = a.driver_id LEFT JOIN users du ON du.id = d.user_id
     LEFT JOIN vehicles v ON v.id = a.vehicle_id
     LEFT JOIN trips t ON t.assignment_id = a.id
     WHERE f.source_freight_id = ? AND f.status <> 'CANCELLED' ORDER BY f.created_at DESC LIMIT 1`, [p.id]);
  res.json({ success: true, data: { freight_id: p.freight_id, status: p.status, taken: Boolean(cl[0]), ...(cl[0] || {}) } });
}));

module.exports = router;
