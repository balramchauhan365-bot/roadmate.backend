// Fire-and-forget notification + audit helpers. They never throw into a request.
const { randomUUID } = require("crypto");
const { pool } = require("../config/db");
const { sendPushToUser } = require("./push");

// ---------------------------------------------------------------------------
// Notification texts. {{name}} placeholders are filled from the event details.
// Admin can still edit any of these from the Notification templates screen: an edited text is never overwritten.
// ---------------------------------------------------------------------------
const DEFAULTS = {
  RIDE_UPDATE: ["{{title}}", "{{text}}"],
  FREIGHT_MATCH: ["New load: {{route}}", "{{freight}} from {{company}}. {{details}}. Open Loads to request it."],
  VENDOR_LOAD: ["New broker load: {{route}}", "{{company}} posted {{freight}}. {{details}}. Open Vendor loads to take it."],
  VENDOR_LOAD_TAKEN: ["Your load was taken: {{route}}", "{{company}} took {{freight}} ({{details}}) with driver {{driver}} and vehicle {{vehicle}}."],
  VENDOR_LINKED: ["{{company}} linked you", "{{company}} added you as a broker/vendor. You can now post loads for them."],
  ASSIGNMENT_OFFERED: ["New load offer: {{route}}", "{{company}} offered you {{freight}}. {{details}}. Vehicle {{vehicle}}. Open Offers to accept."],
  ASSIGNMENT_REQUESTED: ["Driver requested {{freight}}", "{{driver}} ({{vehicle}}) asked for {{freight}} · {{route}}. {{details}}. Open Assignments to accept."],
  ASSIGNMENT_ACCEPTED: ["Offer accepted: {{route}}", "{{driver}} accepted {{freight}} with {{vehicle}}. {{details}}. Open Assignments and press Confirm."],
  ASSIGNMENT_ASSIGNED: ["Assignment confirmed: {{route}}", "{{freight}} is confirmed. Driver {{driver}}, vehicle {{vehicle}}. {{details}}."],
  ASSIGNMENT_REJECTED: ["Offer rejected: {{route}}", "{{driver}} rejected {{freight}} ({{vehicle}}).{{reason_line}}"],
  ASSIGNMENT_CANCELLED: ["Assignment cancelled: {{route}}", "{{freight}} ({{driver}}, {{vehicle}}) was cancelled by {{by}}.{{reason_line}}"],
  ASSIGNMENT_COMPLETED: ["Assignment completed: {{route}}", "{{freight}} with {{driver}} ({{vehicle}}) is completed."],
  ASSIGNMENT_STATUS: ["Assignment {{status}}", "Assignment for {{freight}} ({{route}}) is now {{status}}."],
  TRIP_ASSIGNED: ["Trip ready: {{route}}", "{{freight}}. {{details}}. Vehicle {{vehicle}}. Start pickup when you are ready."],
  TRIP_PICKUP_STARTED: ["Pickup started: {{route}}", "{{driver}} is going for pickup of {{freight}} in {{vehicle}}. {{details}}."],
  TRIP_PICKED_UP: ["Load picked up: {{route}}", "{{driver}} picked up {{freight}} in {{vehicle}}. {{details}}."],
  TRIP_IN_TRANSIT: ["On the way: {{route}}", "{{freight}} is in transit with {{driver}} ({{vehicle}})."],
  TRIP_DELIVERED: ["Delivered: {{route}}", "{{freight}} was delivered by {{driver}} ({{vehicle}}). Next: upload proof of delivery, then the transporter closes the trip."],
  TRIP_CLOSED: ["Trip closed: {{route}}", "{{freight}} is closed. Driver {{driver}}, vehicle {{vehicle}}. Thank you."],
  TRIP_CANCELLED: ["Trip cancelled: {{route}}", "Trip for {{freight}} ({{driver}}, {{vehicle}}) was cancelled by {{by}}.{{reason_line}}"],
  TRIP_STATUS: ["Trip {{status}}", "Trip for {{freight}} ({{route}}) is now {{status}}."],
  POD_UPLOADED: ["POD uploaded: {{route}}", "{{driver}} uploaded the proof of delivery for {{freight}} ({{vehicle}}). Check it and close the trip."],
  VERIFICATION: ["{{entity_title}} {{status}}: {{name}}", "Your {{entity}} {{name}} was {{status}} by admin.{{reason_line}}"],
  VERIFICATION_REQUEST: ["Verify new {{entity}}", "{{summary}}"],
  DOCUMENT_UPLOADED: ["Document uploaded: {{doc}}", "{{summary}}"],
  LOGIN: ["Login ho gaya", "{{name}}, Roadmate me aapka swagat hai. Ab is phone par sab notification aayengi."],
  CANCELLATION: ["Load cancelled: {{route}}", "{{freight}} ({{details}}) was cancelled by {{by}}.{{reason_line}}"],
  PICKUP_REMINDER: ["Pickup reminder: {{route}}", "Pickup of {{freight}} is {{when}}. Driver {{driver}}, vehicle {{vehicle}}. {{details}}."],
  DOCUMENT_EXPIRY: ["Expiry alert: {{what}}", "{{what}} {{when}} ({{date}}). Renew it to keep getting loads."],
};
// the plain texts that older versions saved in the database; they are replaced by the detailed ones above
const OLD_DEFAULTS = {
  FREIGHT_MATCH: ["New matching freight", "{{route}} needs a {{vehicle_type}}. Open Loads to request it."],
  ASSIGNMENT_OFFERED: ["New load offer", "You have an offer for {{freight}} ({{route}})."],
  POD_UPLOADED: ["Proof of delivery uploaded", "POD was uploaded for {{freight}}."],
  VERIFICATION: ["Verification {{status}}", "Your {{entity}} verification is {{status}}."],
};

const tidy = (t) => String(t)
  .replace(/\s+/g, " ")
  .replace(/\s+([.,;:!?])/g, "$1")
  .replace(/(\.\s*){2,}/g, ". ")
  .replace(/(\s·\s*){2,}/g, " · ")
  .replace(/^[\s·.]+|[\s·]+$/g, "")
  .trim();
const fill = (text, vars) => tidy(String(text).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? "").toString().replace(/_/g, " ")));

let seeded = null;
function ensureTemplates() {
  if (!seeded) {
    seeded = (async () => {
      try {
        for (const [k, [t, b]] of Object.entries(DEFAULTS)) {
          await pool.query("INSERT IGNORE INTO notification_templates (template_key, title, body) VALUES (?, ?, ?)", [k, t, b]);
          const old = OLD_DEFAULTS[k];
          if (old) await pool.query("UPDATE notification_templates SET title = ?, body = ? WHERE template_key = ? AND title = ? AND body = ?", [t, b, k, old[0], old[1]]);
        }
      } catch (e) { console.warn("template seed skipped:", e.message); }
    })();
  }
  return seeded;
}

async function template(key) {
  await ensureTemplates();
  try {
    const [rows] = await pool.query("SELECT title, body FROM notification_templates WHERE template_key = ? AND is_active = 1", [key]);
    if (rows[0]) return [rows[0].title, rows[0].body];
  } catch { /* table may not exist yet */ }
  return DEFAULTS[key] || [key, key];
}

async function notify(userId, key, vars = {}, ref = {}) {
  try {
    if (!userId) return;
    const [title, body] = await template(key);
    const t = fill(title, vars).slice(0, 200);
    const b = fill(body, vars);
    const id = randomUUID();
    await pool.query(
      `INSERT INTO notifications (id, recipient_user_id, notification_type, title, message, reference_type, reference_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, key, t, b, ref.type || null, ref.id || null]
    );
    sendPushToUser(userId, {
      title: t, body: b,
      data: { notification_id: id, type: key, reference_type: ref.type || null, reference_id: ref.id || null },
    }).catch(() => {});
  } catch (e) {
    console.warn("notify failed:", e.message);
  }
}

async function audit(req, action, entityType, entityId, newValues = null, oldValues = null) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, old_values, new_values, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), req.user?.id || null, action, entityType, entityId || null,
        oldValues ? JSON.stringify(oldValues) : null, newValues ? JSON.stringify(newValues) : null,
        (req.ip || "").slice(0, 60), String(req.headers["user-agent"] || "").slice(0, 250)]
    );
  } catch (e) {
    console.warn("audit failed:", e.message);
  }
}

module.exports = { notify, audit };

// Keep a broker's original load in step with the transporter's working copy.
async function syncParentFreight(freightId) {
  try {
    const [r] = await pool.query("SELECT status, source_freight_id FROM freights WHERE id = ?", [freightId]);
    const c = r[0];
    if (!c || !c.source_freight_id) return;
    const status = ["CANCELLED", "PUBLISHED", "DRAFT", "EXPIRED"].includes(c.status) ? "PUBLISHED" : c.status;
    await pool.query("UPDATE freights SET status = ?, closed_at = CASE WHEN ? = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE closed_at END WHERE id = ?", [status, status, c.source_freight_id]);
  } catch (e) {
    console.warn("syncParentFreight failed:", e.message);
  }
}
module.exports.syncParentFreight = syncParentFreight;
