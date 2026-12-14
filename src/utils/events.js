// Fire-and-forget notification + audit helpers. They never throw into a request.
const { randomUUID } = require("crypto");
const { pool } = require("../config/db");
const { sendPushToUser } = require("./push");

const FALLBACK = {
  FREIGHT_MATCH: ["New matching freight", "{{route}} needs a {{vehicle_type}}. Open Loads to request it."],
  ASSIGNMENT_OFFERED: ["New load offer", "You have an offer for {{freight}} ({{route}})."],
  ASSIGNMENT_STATUS: ["Assignment {{status}}", "Assignment for {{freight}} is now {{status}}."],
  TRIP_STATUS: ["Trip {{status}}", "Trip for {{freight}} is now {{status}}."],
  POD_UPLOADED: ["Proof of delivery uploaded", "POD was uploaded for {{freight}}."],
  VERIFICATION: ["Verification {{status}}", "Your {{entity}} verification is {{status}}."],
  CANCELLATION: ["Cancelled", "{{freight}} was cancelled."],
};

const fill = (text, vars) => String(text).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? "").toString().replace(/_/g, " "));

async function template(key) {
  try {
    const [rows] = await pool.query("SELECT title, body FROM notification_templates WHERE template_key = ? AND is_active = 1", [key]);
    if (rows[0]) return [rows[0].title, rows[0].body];
  } catch { /* table may not exist yet */ }
  return FALLBACK[key] || [key, key];
}

async function notify(userId, key, vars = {}, ref = {}) {
  try {
    if (!userId) return;
    const [title, body] = await template(key);
    await pool.query(
      `INSERT INTO notifications (id, recipient_user_id, notification_type, title, message, reference_type, reference_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), userId, key, fill(title, vars).slice(0, 200), fill(body, vars), ref.type || null, ref.id || null]
    );
    sendPushToUser(userId, {
      title: fill(title, vars).slice(0, 200), body: fill(body, vars),
      data: { type: key, reference_type: ref.type || null, reference_id: ref.id || null },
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
