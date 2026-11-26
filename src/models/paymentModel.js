
const { pool } = require("../config/db");
const { randomUUID } = require("crypto");

exports.createPayment = async (data) => {
    const id = randomUUID();

    await pool.execute(
        `INSERT INTO payments (
            id, reference_type, reference_id,
            payer_user_id, payer_company_id,
            payee_user_id, payee_company_id,
            amount, currency, payment_method,
            transaction_id, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
        [
            id,
            data.reference_type,
            data.reference_id,
            data.payer_user_id || null,
            data.payer_company_id || null,
            data.payee_user_id || null,
            data.payee_company_id || null,
            data.amount,
            data.currency || "INR",
            data.payment_method || null,
            data.transaction_id || null,
            data.notes || null
        ]
    );

    return this.getPaymentById(id);
};

exports.getPaymentById = async (id) => {
    const [rows] = await pool.execute(
        "SELECT * FROM payments WHERE id = ?",
        [id]
    );

    return rows[0] || null;
};

exports.getPayments = async ({
    conditions = [],
    params = [],
    page = 1,
    limit = 10
} = {}) => {
    const where = conditions.length
        ? `WHERE ${conditions.join(" AND ")}`
        : "";

    const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM payments ${where}`,
        params
    );

    const offset = (page - 1) * limit;

    const [rows] = await pool.execute(
        `SELECT * FROM payments
         ${where}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
    );

    return {
        total: countRows[0].total,
        page,
        limit,
        totalPages: Math.ceil(countRows[0].total / limit),
        data: rows
    };
};

exports.getOwnedCompanyIds = async (userId) => {
    const [rows] = await pool.execute(
        "SELECT id FROM companies WHERE owner_user_id = ?",
        [userId]
    );

    return rows.map(row => row.id);
};

exports.userExists = async (userId) => {
    const [rows] = await pool.execute(
        "SELECT id FROM users WHERE id = ?",
        [userId]
    );

    return rows.length > 0;
};

exports.companyExists = async (companyId) => {
    const [rows] = await pool.execute(
        "SELECT id FROM companies WHERE id = ?",
        [companyId]
    );

    return rows.length > 0;
};
