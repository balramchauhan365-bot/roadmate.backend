// PRD-aligned endpoints that complement the module routes:
// dashboard, reports, masters, settings/config, token refresh and convenience aliases.
const express = require("express");
const PDFDocument = require("pdfkit");
const { pool } = require("../config/db");
const { randomUUID } = require("crypto");
const { authenticateToken, authorizeRoles } = require("../middleware/authMiddleware");
const { generateToken, generateRefreshToken, verifyRefreshToken } = require("../config/jwt");
const { audit, notify } = require("../utils/events");
const { sendPushToUser, checkReceipts, isExpoToken, hashEndpoint, webPushEnabled } = require("../utils/push");
const userController = require("../controllers/userController");
const assignmentController = require("../controllers/assignmentController");
const tripController = require("../controllers/tripController");
const notificationController = require("../controllers/notificationController");

const router = express.Router();
const auth = authenticateToken;
const ok = (res, data) => res.json({ success: true, data });
const fail = (res, code, message) => res.status(code).json({ success: false, message });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error(req.originalUrl, e); fail(res, 500, e.message || "Server error"); } };

// ---------- helpers ----------
async function scope(req) {
  const role = req.user.role;
  if (role === "ADMIN") return { admin: true, companyIds: [], driver: null };
  if (role === "DRIVER") {
    const [d] = await pool.query("SELECT id, company_id FROM drivers WHERE user_id = ? LIMIT 1", [req.user.id]);
    return { driver: d[0] || null, companyIds: d[0] ? [d[0].company_id] : [] };
  }
  const [c] = await pool.query("SELECT id FROM companies WHERE owner_user_id = ? AND is_active = 1", [req.user.id]);
  return { companyIds: c.map((x) => x.id), driver: null };
}
async function canAccessCompany(req, companyId) {
  const sc = await scope(req);
  return Boolean(sc.admin || sc.companyIds.includes(companyId));
}
const inList = (ids) => (ids.length ? ids : ["__none__"]);
async function count(sql, params) { const [r] = await pool.query(sql, params); return Number(r[0]?.n || 0); }

async function settingNumber(key, fallback) {
  try { const [r] = await pool.query("SELECT setting_value FROM app_settings WHERE setting_key = ?", [key]); return Number(r[0]?.setting_value) || fallback; } catch { return fallback; }
}

// ---------- AUTH: refresh ----------
router.post("/auth/refresh", wrap(async (req, res) => {
  const token = req.body?.refresh_token;
  if (!token) return fail(res, 400, "refresh_token is required");
  let decoded;
  try { decoded = verifyRefreshToken(token); } catch { return fail(res, 401, "Invalid or expired refresh token"); }
  const [u] = await pool.query("SELECT id, role, is_active FROM users WHERE id = ?", [decoded.id]);
  if (!u[0] || !u[0].is_active) return fail(res, 401, "Account is inactive");
  const payload = { id: u[0].id, role: u[0].role };
  res.json({ success: true, token: generateToken(payload), refresh_token: generateRefreshToken(payload) });
}));


// ---------- PUSH NOTIFICATIONS ----------
// Mobile app: register / remove an Expo push token
router.post("/notifications/push-token", auth, wrap(async (req, res) => {
  const { token, platform, device_name } = req.body || {};
  if (!isExpoToken(token)) return fail(res, 400, "A valid Expo push token is required");
  const [saved] = await pool.query(
    `INSERT INTO push_tokens (id, user_id, token, platform, device_name, last_seen_at) VALUES (?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), device_name = VALUES(device_name), last_seen_at = NOW()`,
    [randomUUID(), req.user.id, token, String(platform || "").slice(0, 20) || null, String(device_name || "").slice(0, 120) || null]);
  // A brand-new phone (first login, or login after sign-out) gets a welcome notification straight away.
  if (saved && saved.affectedRows === 1) {
    pool.query("SELECT first_name FROM users WHERE id = ?", [req.user.id])
      .then(([u]) => notify(req.user.id, "LOGIN", { name: (u[0] && u[0].first_name) || "Hello" }, { type: "USER", id: req.user.id }))
      .catch((e) => console.warn("login notification failed:", e.message));
  }
  ok(res, { registered: true });
}));
router.delete("/notifications/push-token", auth, wrap(async (req, res) => {
  const token = req.body?.token || req.query.token;
  if (!token) return fail(res, 400, "token is required");
  await pool.query("DELETE FROM push_tokens WHERE token = ? AND user_id = ?", [token, req.user.id]);
  ok(res, { removed: true });
}));

// Website / installed web app: Web Push subscription
router.get("/notifications/web-push/key", auth, (req, res) => {
  const key = process.env.VAPID_PUBLIC_KEY || null;
  ok(res, { enabled: Boolean(key) && webPushEnabled(), public_key: key });
});
router.post("/notifications/web-push/subscribe", auth, wrap(async (req, res) => {
  const sub = req.body?.subscription;
  if (!sub || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return fail(res, 400, "A valid push subscription is required");
  if (!/^https:\/\//.test(sub.endpoint)) return fail(res, 400, "Push endpoint must be https");
  await pool.query(
    `INSERT INTO web_push_subscriptions (id, user_id, endpoint_hash, endpoint, p256dh, auth, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), endpoint = VALUES(endpoint), p256dh = VALUES(p256dh), auth = VALUES(auth), user_agent = VALUES(user_agent)`,
    [randomUUID(), req.user.id, hashEndpoint(sub.endpoint), sub.endpoint, sub.keys.p256dh, sub.keys.auth, String(req.headers["user-agent"] || "").slice(0, 250)]);
  ok(res, { subscribed: true });
}));
router.post("/notifications/web-push/unsubscribe", auth, wrap(async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (!endpoint) return fail(res, 400, "endpoint is required");
  await pool.query("DELETE FROM web_push_subscriptions WHERE endpoint_hash = ? AND user_id = ?", [hashEndpoint(endpoint), req.user.id]);
  ok(res, { unsubscribed: true });
}));

// Send a test push to the signed-in user's own devices
router.post("/notifications/test-push", auth, wrap(async (req, res) => {
  const [t] = await pool.query("SELECT COUNT(*) n FROM push_tokens WHERE user_id = ?", [req.user.id]);
  const [w] = await pool.query("SELECT COUNT(*) n FROM web_push_subscriptions WHERE user_id = ?", [req.user.id]);
  const sent = await sendPushToUser(req.user.id, { title: "Roadmate test", body: "Notifications are working on this device.", data: { type: "TEST" } });
  // wait a few seconds, then ask Expo whether Google (FCM) accepted it
  let receipts = null;
  if (sent.ticket_ids && sent.ticket_ids.length) {
    await new Promise((r) => setTimeout(r, 4000));
    receipts = await checkReceipts(sent.ticket_ids);
  }
  const { ticket_ids, ...sentCounts } = sent;
  ok(res, { app_devices: Number(t[0].n), browser_devices: Number(w[0].n), sent: sentCounts, receipts });
}));

// Creates ONE test notification inside the app for the signed-in user (no phone push).
// Used by notify-check.js to test Expo Go (which shows it as an in-app banner within ~25 seconds).
router.post("/notifications/test-inapp", auth, wrap(async (req, res) => {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO notifications (id, recipient_user_id, notification_type, title, message, reference_type, reference_id)
     VALUES (?, ?, 'TEST', ?, ?, NULL, NULL)`,
    [id, req.user.id, "Roadmate test", "Agar ye dikh raha hai to notification sahi chal rahi hai. " + new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })]
  );
  ok(res, { id });
}));

// ---------- USERS: /users/me ----------
router.get("/users/me", auth, userController.getMyProfile);
router.put("/users/me", auth, userController.updateMyProfile);

// ---------- Aliases from the PRD ----------
router.get("/driver/freights", auth, authorizeRoles("DRIVER", "ADMIN"), assignmentController.getAvailableFreights);
router.get("/freights/:id/matches", auth, authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"), (req, res, next) => {
  req.params.freightId = req.params.id;
  return assignmentController.getMatchingOptions(req, res, next);
});
router.post("/trips/:id/status", auth, tripController.updateTripStatus);
router.post("/notifications/:id/read", auth, notificationController.markAsRead);

router.get("/drivers/:id/trips", auth, wrap(async (req, res) => {
  const [d] = await pool.query("SELECT id, user_id, company_id FROM drivers WHERE id = ?", [req.params.id]);
  if (!d[0]) return fail(res, 404, "Driver not found");
  const self = d[0].user_id === req.user.id;
  if (!self && !(await canAccessCompany(req, d[0].company_id))) return fail(res, 403, "You do not have access to this driver");
  const [rows] = await pool.query(
    `SELECT t.*, f.freight_id AS freight_number, sl.city AS source_city, dl.city AS destination_city, v.vehicle_number
     FROM trips t JOIN freights f ON f.id = t.freight_id
     LEFT JOIN locations sl ON sl.id = f.source_location_id LEFT JOIN locations dl ON dl.id = f.destination_location_id
     LEFT JOIN vehicles v ON v.id = t.vehicle_id
     WHERE t.driver_id = ? ORDER BY t.created_at DESC`, [req.params.id]);
  res.json({ success: true, count: rows.length, data: rows });
}));

router.get("/vehicles/:id/documents", auth, wrap(async (req, res) => {
  const [v] = await pool.query("SELECT id, company_id, driver_id FROM vehicles WHERE id = ?", [req.params.id]);
  if (!v[0]) return fail(res, 404, "Vehicle not found");
  let allowed = await canAccessCompany(req, v[0].company_id);
  if (!allowed && req.user.role === "DRIVER") {
    const sc = await scope(req); allowed = Boolean(sc.driver && sc.driver.id === v[0].driver_id);
  }
  if (!allowed) return fail(res, 403, "You do not have access to this vehicle");
  const [rows] = await pool.query("SELECT * FROM documents WHERE entity_type = 'VEHICLE' AND entity_id = ? ORDER BY created_at DESC", [req.params.id]);
  res.json({ success: true, count: rows.length, data: rows });
}));

// ---------- BILTY PDF ----------
router.get("/bilties/:id/pdf", auth, wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT b.*, co.company_name, co.owner_user_id, sl.city AS pickup_city, dl.city AS destination_city,
            v.vehicle_number, du.first_name AS driver_first_name, du.last_name AS driver_last_name, d.user_id AS driver_user_id
     FROM bilties b JOIN companies co ON co.id = b.company_id
     LEFT JOIN locations sl ON sl.id = b.pickup_location_id LEFT JOIN locations dl ON dl.id = b.destination_location_id
     LEFT JOIN vehicles v ON v.id = b.vehicle_id LEFT JOIN drivers d ON d.id = b.driver_id LEFT JOIN users du ON du.id = d.user_id
     WHERE b.id = ?`, [req.params.id]);
  const b = rows[0];
  if (!b) return fail(res, 404, "Bilty not found");
  if (!(await canAccessCompany(req, b.company_id)) && b.driver_user_id !== req.user.id) return fail(res, 403, "You do not have access to this bilty");

  const doc = new PDFDocument({ size: "A4", margin: 48 });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${String(b.bilty_number).replace(/[^\w-]/g, "_")}.pdf"`);
  doc.pipe(res);
  doc.fontSize(20).text("BILTY / CONSIGNMENT NOTE", { align: "center" });
  doc.moveDown(0.3).fontSize(10).fillColor("#555").text(`${b.company_name}  |  No. ${b.bilty_number}  |  ${new Date(b.created_at).toLocaleDateString("en-IN")}  |  Status: ${b.status}`, { align: "center" });
  doc.moveDown(1).fillColor("#000").fontSize(11);
  const total = Number(b.freight_charge || 0) + Number(b.other_charges || 0);
  const line = (k, v) => { const y = doc.y; doc.font("Helvetica-Bold").text(k, 48, y, { width: 170 }); doc.font("Helvetica").text(String(v ?? "-"), 225, y, { width: 320 }); doc.moveDown(0.5); };
  line("Consignor", b.consignor_name); line("Consignee", b.consignee_name);
  line("From", b.pickup_city); line("To", b.destination_city);
  line("Goods", b.goods_type); line("Packages", b.packages);
  line("Weight", b.weight ? `${b.weight} ${b.weight_unit || ""}` : "-"); line("Declared value", b.declared_value);
  line("Vehicle", b.vehicle_number); line("Driver", [b.driver_first_name, b.driver_last_name].filter(Boolean).join(" "));
  line("Freight charge", b.freight_charge); line("Other charges", b.other_charges); line("Total", total || "-");
  doc.moveDown(4);
  const y = doc.y; doc.fontSize(10);
  ["Consignor", "Driver", "Consignee"].forEach((t, i) => { doc.moveTo(48 + i * 180, y).lineTo(190 + i * 180, y).stroke(); doc.text(t, 48 + i * 180, y + 4, { width: 142, align: "center" }); });
  doc.end();
}));

// ---------- DASHBOARD ----------
router.get("/dashboard/summary", auth, wrap(async (req, res) => {
  const sc = await scope(req);
  const ids = inList(sc.companyIds);

  if (req.user.role === "DRIVER") {
    if (!sc.driver) return ok(res, { linked: false, active_trips: 0, pending_offers: 0, matching_loads: 0 });
    const d = sc.driver.id;
    return ok(res, {
      linked: true,
      active_trips: await count("SELECT COUNT(*) n FROM trips WHERE driver_id = ? AND status NOT IN ('CLOSED','CANCELLED')", [d]),
      pending_offers: await count("SELECT COUNT(*) n FROM assignments WHERE driver_id = ? AND status IN ('OFFERED','REQUESTED')", [d]),
      matching_loads: await count("SELECT COUNT(*) n FROM freights WHERE company_id = ? AND status = 'PUBLISHED'", [sc.driver.company_id]),
      completed_trips: await count("SELECT COUNT(*) n FROM trips WHERE driver_id = ? AND status = 'CLOSED'", [d]),
    });
  }

  const W = sc.admin ? "1=1" : "company_id IN (?)";
  const P = sc.admin ? [] : [ids];
  const T = sc.admin ? "1=1" : "f.company_id IN (?)";
  const data = {
    todays_trips: await count(`SELECT COUNT(*) n FROM trips t JOIN freights f ON f.id=t.freight_id WHERE ${T} AND (DATE(t.created_at)=CURDATE() OR t.status IN ('PICKUP_STARTED','PICKED_UP','IN_TRANSIT'))`, P),
    pending_assignments: await count(`SELECT COUNT(*) n FROM assignments a JOIN freights f ON f.id=a.freight_id WHERE ${T} AND a.status IN ('OFFERED','REQUESTED','ACCEPTED')`, P),
    active_vehicles: await count(`SELECT COUNT(*) n FROM vehicles WHERE ${W} AND is_active=1 AND verification_status='VERIFIED'`, P),
    available_drivers: await count(`SELECT COUNT(*) n FROM drivers WHERE ${W} AND is_active=1 AND verification_status='VERIFIED' AND availability_status='AVAILABLE'`, P),
    open_freight: await count(`SELECT COUNT(*) n FROM freights WHERE ${W} AND status IN ('DRAFT','PUBLISHED','OFFERED','ACCEPTED')`, P),
    in_transit: await count(`SELECT COUNT(*) n FROM trips t JOIN freights f ON f.id=t.freight_id WHERE ${T} AND t.status IN ('PICKUP_STARTED','PICKED_UP','IN_TRANSIT')`, P),
    delivered_pending_closure: await count(`SELECT COUNT(*) n FROM trips t JOIN freights f ON f.id=t.freight_id WHERE ${T} AND t.status='DELIVERED'`, P),
  };
  data.document_expiry_alerts = (await buildAlerts(sc)).length;
  ok(res, data);
}));

async function buildAlerts(sc) {
  const days = await settingNumber("expiry_alert_days", 30);
  const ids = inList(sc.companyIds);
  const W = sc.admin ? "1=1" : "company_id IN (?)";
  const P = sc.admin ? [] : [ids];
  const out = [];
  const push = (type, entity_id, label, field, date) => {
    if (!date) return;
    const left = Math.ceil((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    if (left <= days) out.push({ type, entity_id, label, field, expiry: date, days_left: left, expired: left < 0 });
  };
  const [vehicles] = await pool.query(`SELECT id, vehicle_number, registration_expiry, insurance_expiry, fitness_expiry, permit_expiry FROM vehicles WHERE ${W} AND is_active = 1`, P);
  for (const v of vehicles) for (const f of ["registration_expiry", "insurance_expiry", "fitness_expiry", "permit_expiry"]) push("VEHICLE", v.id, v.vehicle_number, f.replace("_expiry", ""), v[f]);
  const [drivers] = await pool.query(`SELECT d.id, d.license_expiry, u.first_name, u.last_name FROM drivers d JOIN users u ON u.id = d.user_id WHERE ${W.replace("company_id", "d.company_id")} AND d.is_active = 1`, P);
  for (const d of drivers) push("DRIVER", d.id, `${d.first_name} ${d.last_name || ""}`.trim(), "licence", d.license_expiry);
  return out.sort((a, b) => a.days_left - b.days_left);
}

router.get("/dashboard/alerts", auth, authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"), wrap(async (req, res) => {
  const list = await buildAlerts(await scope(req));
  res.json({ success: true, count: list.length, data: list });
}));

// ---------- REPORTS (role-scoped) ----------
router.get("/reports/summary", auth, authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"), wrap(async (req, res) => {
  const sc = await scope(req);
  const P = sc.admin ? [] : [inList(sc.companyIds)];
  const F = sc.admin ? "1=1" : "f.company_id IN (?)";
  const C = sc.admin ? "1=1" : "company_id IN (?)";
  const from = req.query.from ? new Date(req.query.from) : null;
  const to = req.query.to ? new Date(req.query.to) : null;
  const range = (col) => `${from ? ` AND ${col} >= ?` : ""}${to ? ` AND ${col} < DATE_ADD(?, INTERVAL 1 DAY)` : ""}`;
  const rp = [...(from ? [from] : []), ...(to ? [to] : [])];

  const [freightByStatus] = await pool.query(`SELECT f.status, COUNT(*) AS count FROM freights f WHERE ${F}${range("f.created_at")} GROUP BY f.status`, [...P, ...rp]);
  const [tripsByStatus] = await pool.query(`SELECT t.status, COUNT(*) AS count FROM trips t JOIN freights f ON f.id = t.freight_id WHERE ${F}${range("t.created_at")} GROUP BY t.status`, [...P, ...rp]);
  const [vehicleUtil] = await pool.query(
    `SELECT v.id, v.vehicle_number, v.vehicle_type, v.status, COUNT(t.id) AS trips,
            SUM(CASE WHEN t.status IN ('DELIVERED','CLOSED') THEN 1 ELSE 0 END) AS completed
     FROM vehicles v LEFT JOIN trips t ON t.vehicle_id = v.id WHERE ${C.replace("company_id", "v.company_id")} GROUP BY v.id ORDER BY trips DESC LIMIT 50`, P);
  const [driverActivity] = await pool.query(
    `SELECT d.id, u.first_name, u.last_name, d.availability_status, COUNT(t.id) AS trips,
            SUM(CASE WHEN t.status IN ('DELIVERED','CLOSED') THEN 1 ELSE 0 END) AS completed
     FROM drivers d JOIN users u ON u.id = d.user_id LEFT JOIN trips t ON t.driver_id = d.id
     WHERE ${C.replace("company_id", "d.company_id")} GROUP BY d.id, u.first_name, u.last_name, d.availability_status ORDER BY trips DESC LIMIT 50`, P);
  const [fin] = await pool.query(
    `SELECT COUNT(*) AS closed_freights, COALESCE(SUM(COALESCE(f.rate, f.fare, 0)), 0) AS total_freight_value
     FROM freights f WHERE ${F} AND f.status IN ('DELIVERED','CLOSED')${range("f.created_at")}`, [...P, ...rp]);
  const [avg] = await pool.query(
    `SELECT AVG(TIMESTAMPDIFF(HOUR, t.pickup_started_at, t.delivered_at)) AS avg_hours
     FROM trips t JOIN freights f ON f.id = t.freight_id WHERE ${F} AND t.delivered_at IS NOT NULL AND t.pickup_started_at IS NOT NULL`, P);
  ok(res, {
    freight_by_status: freightByStatus, trips_by_status: tripsByStatus,
    vehicle_utilization: vehicleUtil, driver_activity: driverActivity,
    financial: { ...fin[0], total_freight_value: Number(fin[0].total_freight_value) },
    delivery: { avg_hours_pickup_to_delivery: avg[0].avg_hours === null ? null : Number(Number(avg[0].avg_hours).toFixed(1)) },
  });
}));

// ---------- MASTER DATA ----------
router.get("/masters", auth, wrap(async (req, res) => {
  const [rows] = await pool.query("SELECT id, master_type, code, label, sort_order, is_active FROM masters WHERE is_active = 1 ORDER BY master_type, sort_order, label");
  const grouped = {};
  for (const r of rows) (grouped[r.master_type] ||= []).push(r);
  ok(res, grouped);
}));
router.get("/masters/:type", auth, wrap(async (req, res) => {
  const [rows] = await pool.query("SELECT id, master_type, code, label, sort_order, is_active FROM masters WHERE master_type = ? AND is_active = 1 ORDER BY sort_order, label", [req.params.type.toUpperCase()]);
  res.json({ success: true, count: rows.length, data: rows });
}));
router.post("/masters", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const { master_type, code, label, sort_order = 0 } = req.body || {};
  if (!master_type || !code || !label) return fail(res, 400, "master_type, code and label are required");
  const id = randomUUID();
  try {
    await pool.query("INSERT INTO masters (id, master_type, code, label, sort_order) VALUES (?, ?, ?, ?, ?)", [id, String(master_type).toUpperCase(), String(code).toUpperCase(), label, Number(sort_order) || 0]);
  } catch (e) { if (e.code === "ER_DUP_ENTRY") return fail(res, 409, "This master value already exists"); throw e; }
  await audit(req, "MASTER_CREATED", "MASTER", id, req.body);
  res.status(201).json({ success: true, data: { id } });
}));
router.patch("/masters/:id", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const { label, sort_order, is_active } = req.body || {};
  const [r] = await pool.query("UPDATE masters SET label = COALESCE(?, label), sort_order = COALESCE(?, sort_order), is_active = COALESCE(?, is_active) WHERE id = ?",
    [label ?? null, sort_order ?? null, is_active === undefined ? null : (is_active ? 1 : 0), req.params.id]);
  if (!r.affectedRows) return fail(res, 404, "Master value not found");
  await audit(req, "MASTER_UPDATED", "MASTER", req.params.id, req.body);
  ok(res, { id: req.params.id });
}));
router.delete("/masters/:id", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const [r] = await pool.query("UPDATE masters SET is_active = 0 WHERE id = ?", [req.params.id]);
  if (!r.affectedRows) return fail(res, 404, "Master value not found");
  await audit(req, "MASTER_DISABLED", "MASTER", req.params.id);
  ok(res, { id: req.params.id });
}));

// ---------- CONFIG / FEATURE FLAGS ----------
router.get("/config", auth, wrap(async (req, res) => {
  const [rows] = await pool.query("SELECT setting_key, setting_value FROM app_settings WHERE is_public = 1");
  const out = {};
  for (const r of rows) out[r.setting_key] = r.setting_value === "true" ? true : r.setting_value === "false" ? false : (isNaN(Number(r.setting_value)) ? r.setting_value : Number(r.setting_value));
  ok(res, out);
}));
router.get("/admin/settings", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM app_settings ORDER BY setting_key");
  res.json({ success: true, count: rows.length, data: rows });
}));
router.put("/admin/settings/:key", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const value = req.body?.value;
  if (value === undefined || value === null || String(value).length > 500) return fail(res, 400, "value is required (max 500 chars)");
  const [r] = await pool.query("UPDATE app_settings SET setting_value = ?, updated_by = ? WHERE setting_key = ?", [String(value), req.user.id, req.params.key]);
  if (!r.affectedRows) return fail(res, 404, "Setting not found");
  await audit(req, "SETTING_UPDATED", "SETTING", null, { key: req.params.key, value });
  ok(res, { key: req.params.key, value: String(value) });
}));
router.get("/admin/notification-templates", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM notification_templates ORDER BY template_key");
  res.json({ success: true, count: rows.length, data: rows });
}));
router.put("/admin/notification-templates/:key", auth, authorizeRoles("ADMIN"), wrap(async (req, res) => {
  const { title, body, is_active } = req.body || {};
  const [r] = await pool.query("UPDATE notification_templates SET title = COALESCE(?, title), body = COALESCE(?, body), is_active = COALESCE(?, is_active) WHERE template_key = ?",
    [title ?? null, body ?? null, is_active === undefined ? null : (is_active ? 1 : 0), req.params.key]);
  if (!r.affectedRows) return fail(res, 404, "Template not found");
  await audit(req, "TEMPLATE_UPDATED", "TEMPLATE", null, { key: req.params.key });
  ok(res, { key: req.params.key });
}));

module.exports = router;
