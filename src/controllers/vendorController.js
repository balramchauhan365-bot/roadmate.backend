const { randomUUID } = require("crypto");
const { pool } = require("../config/db");

const ok = (res, data, extra = {}) => res.json({ success: true, count: Array.isArray(data) ? data.length : undefined, ...extra, data });
const fail = (res, code, message) => res.status(code).json({ success: false, message });

const ownCompanyIds = async (userId) => {
  const [rows] = await pool.query("SELECT id FROM companies WHERE owner_user_id = ? AND is_active = 1", [userId]);
  return rows.map((r) => r.id);
};

const COMPANY_COLS = "id, company_name, company_type, phone, email, gst_number, city, state, verification_status";

// GET /vendors  -> transporter sees linked vendors/brokers, broker sees linked transporters
exports.list = async (req, res) => {
  try {
    const { role, id } = req.user;
    let rels;
    if (role === "ADMIN") {
      [rels] = await pool.query("SELECT * FROM vendor_relationships ORDER BY created_at DESC");
    } else {
      const ids = await ownCompanyIds(id);
      if (!ids.length) return ok(res, []);
      const col = role === "TRANSPORTER" ? "transporter_company_id" : "vendor_company_id";
      [rels] = await pool.query(`SELECT * FROM vendor_relationships WHERE ${col} IN (?) ORDER BY created_at DESC`, [ids]);
    }
    const companyIds = [...new Set(rels.flatMap((r) => [r.transporter_company_id, r.vendor_company_id]))];
    let map = {};
    if (companyIds.length) {
      const [cs] = await pool.query(`SELECT ${COMPANY_COLS} FROM companies WHERE id IN (?)`, [companyIds]);
      map = Object.fromEntries(cs.map((c) => [c.id, c]));
    }
    const data = rels.map((r) => {
      const t = map[r.transporter_company_id] || {};
      const v = map[r.vendor_company_id] || {};
      const other = role === "BROKER" ? t : v;
      return {
        ...r,
        transporter_name: t.company_name,
        vendor_name: v.company_name,
        company_name: other.company_name, company_type: other.company_type,
        phone: other.phone, email: other.email, gst_number: other.gst_number,
        city: other.city, state: other.state, company_verification: other.verification_status
      };
    });
    return ok(res, data);
  } catch (e) {
    console.error("vendors list:", e);
    if (e.code === "ER_NO_SUCH_TABLE") return fail(res, 500, "vendor_relationships table missing. Run migrations/001_vendor_relationships.sql");
    return fail(res, 500, "Failed to fetch vendors");
  }
};

// POST /vendors { gst_number | phone | vendor_company_id, notes }
exports.create = async (req, res) => {
  try {
    if (!["TRANSPORTER", "ADMIN"].includes(req.user.role)) return fail(res, 403, "Only transporters can add vendors");
    const { gst_number, phone, vendor_company_id, notes, transporter_company_id } = req.body;
    let tId = transporter_company_id;
    if (req.user.role === "TRANSPORTER") {
      const ids = await ownCompanyIds(req.user.id);
      if (!ids.length) return fail(res, 400, "Create your company profile first");
      tId = ids[0];
    }
    if (!tId) return fail(res, 400, "transporter_company_id is required");

    let vendor;
    if (vendor_company_id) [[vendor]] = await pool.query(`SELECT ${COMPANY_COLS} FROM companies WHERE id = ? LIMIT 1`, [vendor_company_id]);
    else if (gst_number) [[vendor]] = await pool.query(`SELECT ${COMPANY_COLS} FROM companies WHERE gst_number = ? LIMIT 1`, [String(gst_number).trim()]);
    else if (phone) [[vendor]] = await pool.query(`SELECT ${COMPANY_COLS} FROM companies WHERE phone = ? LIMIT 1`, [String(phone).trim()]);
    else return fail(res, 400, "Provide the vendor's GST number or phone");

    if (!vendor) return fail(res, 404, "No broker/vendor company found with these details. They must register and create a company first.");
    if (!["BROKER", "VENDOR"].includes(vendor.company_type)) return fail(res, 400, "That company is not a broker or vendor");
    if (vendor.id === tId) return fail(res, 400, "You cannot add your own company");

    const id = randomUUID();
    await pool.query(
      "INSERT INTO vendor_relationships (id, transporter_company_id, vendor_company_id, status, notes) VALUES (?, ?, ?, 'ACTIVE', ?)",
      [id, tId, vendor.id, notes || null]
    );
    return res.status(201).json({ success: true, message: "Vendor linked", data: { id, ...vendor } });
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY") return fail(res, 409, "This vendor is already linked");
    if (e.code === "ER_NO_SUCH_TABLE") return fail(res, 500, "vendor_relationships table missing. Run migrations/001_vendor_relationships.sql");
    console.error("vendors create:", e);
    return fail(res, 500, "Failed to add vendor");
  }
};

async function canManage(req, rel) {
  if (req.user.role === "ADMIN") return true;
  if (req.user.role !== "TRANSPORTER") return false;
  const ids = await ownCompanyIds(req.user.id);
  return ids.includes(rel.transporter_company_id);
}

exports.update = async (req, res) => {
  try {
    const [[rel]] = await pool.query("SELECT * FROM vendor_relationships WHERE id = ?", [req.params.id]);
    if (!rel) return fail(res, 404, "Relationship not found");
    if (!(await canManage(req, rel))) return fail(res, 403, "Not allowed");
    const { status, notes } = req.body;
    if (status && !["ACTIVE", "BLOCKED"].includes(status)) return fail(res, 400, "status must be ACTIVE or BLOCKED");
    await pool.query("UPDATE vendor_relationships SET status = COALESCE(?, status), notes = COALESCE(?, notes) WHERE id = ?", [status || null, notes ?? null, rel.id]);
    return ok(res, { id: rel.id, status: status || rel.status, notes: notes ?? rel.notes });
  } catch (e) { console.error("vendors update:", e); return fail(res, 500, "Failed to update vendor"); }
};

exports.remove = async (req, res) => {
  try {
    const [[rel]] = await pool.query("SELECT * FROM vendor_relationships WHERE id = ?", [req.params.id]);
    if (!rel) return fail(res, 404, "Relationship not found");
    if (!(await canManage(req, rel))) return fail(res, 403, "Not allowed");
    await pool.query("DELETE FROM vendor_relationships WHERE id = ?", [rel.id]);
    return res.json({ success: true, message: "Vendor removed" });
  } catch (e) { console.error("vendors remove:", e); return fail(res, 500, "Failed to remove vendor"); }
};
