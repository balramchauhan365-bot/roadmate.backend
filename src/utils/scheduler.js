// Background reminders (run every 15 minutes while the server is awake):
//  - PICKUP_REMINDER : an ASSIGNED load whose pickup time is within the next 2 hours
//  - DOCUMENT_EXPIRY : licence / insurance / fitness / permit / registration / uploaded documents about to expire
// Each reminder is sent once (checked in the notifications table), so nobody is spammed.
const { pool } = require("../config/db");
const { notify } = require("./events");
const N = require("./notifyEvents");

const uniq = (a) => [...new Set(a.filter(Boolean))];
const startOfDay = (d) => new Date(d).setHours(0, 0, 0, 0);

async function alreadySent(userId, type, refId, refType, like) {
  const [r] = await pool.query(
    "SELECT 1 FROM notifications WHERE recipient_user_id = ? AND notification_type = ? AND reference_id = ? AND reference_type = ? AND message LIKE ? LIMIT 1",
    [userId, type, refId, refType, like || "%"]);
  return r.length > 0;
}

async function pickupReminders() {
  const [rows] = await pool.query(
    `SELECT a.id FROM assignments a JOIN freights f ON f.id = a.freight_id
     WHERE a.status = 'ASSIGNED' AND f.pickup_start IS NOT NULL
       AND f.pickup_start BETWEEN DATE_SUB(NOW(), INTERVAL 1 DAY) AND DATE_ADD(NOW(), INTERVAL 2 DAY)
       AND NOT EXISTS (SELECT 1 FROM trips t WHERE t.assignment_id = a.id AND t.status NOT IN ('ASSIGNED'))`);
  let sent = 0;
  for (const r of rows) {
    const a = await N.assignmentCtx(r.id); if (!a) continue;
    const mins = Math.round((new Date(a.pickup_start).getTime() - Date.now()) / 60000);
    if (mins <= 0 || mins > 120) continue;
    const when = mins >= 60 ? `in about ${Math.round(mins / 60)} hour${mins >= 90 ? "s" : ""}` : `in ${mins} minutes`;
    const brokerRow = a.source_freight_id
      ? (await pool.query("SELECT co.owner_user_id AS uid FROM freights pf JOIN companies co ON co.id = pf.company_id WHERE pf.id = ?", [a.source_freight_id]))[0][0]
      : null;
    for (const u of uniq([a.driver_user_id, a.owner_user_id, brokerRow?.uid])) {
      if (await alreadySent(u, "PICKUP_REMINDER", a.id, "ASSIGNMENT")) continue;
      await notify(u, "PICKUP_REMINDER", { ...N.baseVars(a), when }, { type: "ASSIGNMENT", id: a.id });
      sent++;
    }
  }
  return sent;
}

async function settingDays() {
  try { const [r] = await pool.query("SELECT setting_value FROM app_settings WHERE setting_key = 'expiry_alert_days'"); return Number(r[0]?.setting_value) || 30; } catch { return 30; }
}

async function documentExpiry() {
  const maxDays = await settingDays();
  const items = []; // { users, label, field, date, ref, refType }
  const [veh] = await pool.query(
    `SELECT v.id, v.vehicle_number, v.registration_expiry, v.insurance_expiry, v.fitness_expiry, v.permit_expiry, c.owner_user_id, d.user_id AS driver_uid
     FROM vehicles v JOIN companies c ON c.id = v.company_id LEFT JOIN drivers d ON d.id = v.driver_id WHERE v.is_active = 1`);
  for (const v of veh) for (const f of ["registration", "insurance", "fitness", "permit"]) {
    items.push({ users: uniq([v.owner_user_id, v.driver_uid]), label: `${f[0].toUpperCase() + f.slice(1)} of ${v.vehicle_number}`, key: f, date: v[`${f}_expiry`], ref: v.id, refType: "VEHICLE" });
  }
  const [drv] = await pool.query(
    `SELECT d.id, d.user_id, d.license_expiry, CONCAT_WS(' ', u.first_name, u.last_name) AS name, c.owner_user_id
     FROM drivers d JOIN users u ON u.id = d.user_id LEFT JOIN companies c ON c.id = d.company_id WHERE d.is_active = 1`);
  for (const d of drv) items.push({ users: uniq([d.user_id, d.owner_user_id]), label: `Driving licence of ${d.name}`, key: "licence", date: d.license_expiry, ref: d.id, refType: "DRIVER" });

  let sent = 0;
  for (const it of items) {
    if (!it.date) continue;
    const left = Math.ceil((startOfDay(it.date) - startOfDay(Date.now())) / 86400000);
    if (left > maxDays) continue;
    const bucket = left < 0 ? "EXP0" : left <= 1 ? "EXP1" : left <= 7 ? "EXP7" : "EXP30";
    const when = left < 0 ? `expired ${Math.abs(left)} day${left === -1 ? "" : "s"} ago` : left === 0 ? "expires today" : `expires in ${left} day${left === 1 ? "" : "s"}`;
    for (const u of it.users) {
      if (await alreadySent(u, "DOCUMENT_EXPIRY", it.ref, bucket, `${it.label}%`)) continue;
      await notify(u, "DOCUMENT_EXPIRY", { what: it.label, when, date: N.fmtDate(it.date) }, { type: bucket, id: it.ref });
      sent++;
    }
  }
  return sent;
}

async function runOnce() {
  try {
    const p = await pickupReminders();
    const d = await documentExpiry();
    if (p || d) console.log(`⏰ reminders sent: ${p} pickup, ${d} expiry`);
    return { pickup: p, expiry: d };
  } catch (e) { console.warn("scheduler failed:", e.message); return null; }
}

function start() {
  if (process.env.DISABLE_SCHEDULER === "1") return;
  setTimeout(runOnce, 60 * 1000).unref?.();
  setInterval(runOnce, 15 * 60 * 1000).unref?.();
}

module.exports = { start, runOnce, pickupReminders, documentExpiry };
