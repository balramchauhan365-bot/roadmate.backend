// A User posts a requirement; a driver or transporter views and accepts it.
// Phone numbers are shared (both ways) only after acceptance.
const router = require("express").Router();
const { randomUUID } = require("crypto");
const { pool } = require("../config/db");
const { authenticateToken: auth, authorizeRoles: roles } = require("../middleware/authMiddleware");
const { notify, audit } = require("../utils/events");

const wrap = (fn) => async (req, res) => {
  try { res.json({ success: true, data: await fn(req) }); }
  catch (e) {
    if (!e.code_) console.error(e);
    res.status(e.code_ || 500).json({ success: false, message: e.code_ ? e.message : "Something went wrong" });
  }
};
const fail = (code, message) => { throw Object.assign(new Error(message), { code_: code }); };
const text = (v, max = 100) => String(v ?? "").trim().slice(0, max);

router.use(auth, roles("USER", "DRIVER", "TRANSPORTER"));

router.post("/", roles("USER"), wrap(async (req) => {
  const b = req.body || {};
  const from = text(b.from_city), to = text(b.to_city), goods = text(b.goods_type), kg = Math.floor(Number(b.weight_kg));
  if (!from || !to || !goods || !(kg > 0 && kg <= 100000)) fail(400, "Enter pickup, drop, goods and weight in kg");
  const id = randomUUID();
  await pool.query("INSERT INTO requirements (id, user_id, from_city, to_city, goods_type, weight_kg, needed_on) VALUES (?,?,?,?,?,?,?)",
    [id, req.user.id, from, to, goods, kg, text(b.needed_on, 50) || null]);
  await audit(req, "REQUIREMENT_POSTED", "REQUIREMENT", id, b);
  return { id };
}));

// User: own requirements. Driver / transporter: all open ones + the ones they accepted.
router.get("/", wrap(async (req) => {
  const me = req.user.id, isUser = req.user.role === "USER";
  const [rows] = await pool.query(
    `SELECT r.id, r.from_city, r.to_city, r.goods_type, r.weight_kg, r.needed_on, r.status,
       CONCAT_WS(' ', u.first_name, u.last_name) AS user_name,
       CONCAT_WS(' ', a.first_name, a.last_name) AS accepted_by_name, a.role AS accepted_by_role,
       IF(r.status = 'ACCEPTED', IF(r.user_id = ?, a.mobile, u.mobile), NULL) AS phone
     FROM requirements r JOIN users u ON u.id = r.user_id LEFT JOIN users a ON a.id = r.accepted_by_user_id
     WHERE ${isUser ? "r.user_id = ?" : "(r.status = 'OPEN' AND u.is_active = 1) OR r.accepted_by_user_id = ?"}
     ORDER BY r.created_at DESC LIMIT 100`, [me, me]);
  return rows;
}));

router.post("/:id/accept", roles("DRIVER", "TRANSPORTER"), wrap(async (req) => {
  // single UPDATE, so only the first person to accept gets it
  const [done] = await pool.query(
    "UPDATE requirements SET status = 'ACCEPTED', accepted_by_user_id = ?, accepted_at = NOW() WHERE id = ? AND status = 'OPEN'",
    [req.user.id, req.params.id]);
  if (!done.affectedRows) fail(409, "This request is no longer open");
  const [[r]] = await pool.query("SELECT user_id, from_city, to_city FROM requirements WHERE id = ?", [req.params.id]);
  await notify(r.user_id, "RIDE_UPDATE", { title: "Request accepted", text: `${r.from_city} to ${r.to_city}. Open the app to call.` }, { type: "REQUIREMENT", id: req.params.id });
  await audit(req, "REQUIREMENT_ACCEPTED", "REQUIREMENT", req.params.id);
  return { status: "ACCEPTED" };
}));

module.exports = router;
