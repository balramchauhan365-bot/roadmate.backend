const { pool } = require("../config/db");

// ==========================================
// GET ALL COMPANIES
// ==========================================
async function getAllCompanies({
    search = "",
    company_type = "",
    verification_status = "",
    is_active = ""
} = {}) {

    let sql = `
        SELECT
            c.*,
            u.first_name AS owner_first_name,
            u.last_name AS owner_last_name,
            u.mobile AS owner_mobile,
            u.email AS owner_email
        FROM companies c
        LEFT JOIN users u
            ON c.owner_user_id = u.id
        WHERE 1 = 1
    `;

    const params = [];

    if (search) {
        sql += `
            AND (
                c.company_name LIKE ?
                OR c.gst_number LIKE ?
                OR c.registration_number LIKE ?
                OR c.phone LIKE ?
                OR c.email LIKE ?
                OR c.city LIKE ?
            )
        `;

        const keyword = `%${search}%`;

        params.push(
            keyword,
            keyword,
            keyword,
            keyword,
            keyword,
            keyword
        );
    }

    if (company_type) {
        sql += ` AND c.company_type = ? `;
        params.push(company_type);
    }

    if (verification_status) {
        sql += ` AND c.verification_status = ? `;
        params.push(verification_status);
    }

    if (is_active !== "") {
        sql += ` AND c.is_active = ? `;
        params.push(is_active);
    }

    sql += ` ORDER BY c.created_at DESC `;

    const [rows] = await pool.query(sql, params);

    return rows;
}


// ==========================================
// GET COMPANY BY ID
// ==========================================
async function getCompanyById(id) {

    const [rows] = await pool.query(
        `
        SELECT
            c.*,
            u.first_name AS owner_first_name,
            u.last_name AS owner_last_name,
            u.mobile AS owner_mobile,
            u.email AS owner_email
        FROM companies c
        LEFT JOIN users u
            ON c.owner_user_id = u.id
        WHERE c.id = ?
        LIMIT 1
        `,
        [id]
    );

    return rows[0] || null;
}


// ==========================================
// GET COMPANY BY USER ID
// IMPORTANT: owner_user_id
// ==========================================
async function getCompanyByUserId(userId) {

    const [rows] = await pool.query(
        `
        SELECT *
        FROM companies
        WHERE owner_user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [userId]
    );

    return rows[0] || null;
}


// ==========================================
// CREATE COMPANY
// ==========================================
async function createCompany({
    owner_user_id,
    company_name,
    company_type,
    registration_number,
    gst_number,
    phone,
    email,
    address_line1,
    address_line2,
    city,
    state,
    pincode
}) {

    await pool.query(
        `
        INSERT INTO companies
        (
            id,
            owner_user_id,
            company_name,
            company_type,
            registration_number,
            gst_number,
            phone,
            email,
            address_line1,
            address_line2,
            city,
            state,
            pincode,
            verification_status,
            is_active,
            created_at,
            updated_at
        )
        VALUES
        (
            UUID(),
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            'PENDING',
            1,
            NOW(),
            NOW()
        )
        `,
        [
            owner_user_id,
            company_name,
            company_type,
            registration_number || null,
            gst_number || null,
            phone || null,
            email || null,
            address_line1 || null,
            address_line2 || null,
            city || null,
            state || null,
            pincode || null
        ]
    );

    // UUID hai, isliye insertId use nahi karna
    return getCompanyByUserId(owner_user_id);
}


// ==========================================
// UPDATE COMPANY
// ==========================================
async function updateCompany(id, data) {

    const allowedFields = [
        "company_name",
        "company_type",
        "registration_number",
        "gst_number",
        "phone",
        "email",
        "address_line1",
        "address_line2",
        "city",
        "state",
        "pincode"
    ];

    const updates = [];
    const values = [];

    for (const field of allowedFields) {

        if (Object.prototype.hasOwnProperty.call(data, field)) {

            updates.push(`${field} = ?`);

            values.push(
                data[field] === ""
                    ? null
                    : data[field]
            );
        }
    }

    if (updates.length === 0) {
        return getCompanyById(id);
    }

    updates.push("updated_at = NOW()");

    values.push(id);

    await pool.query(
        `
        UPDATE companies
        SET ${updates.join(", ")}
        WHERE id = ?
        `,
        values
    );

    return getCompanyById(id);
}


// ==========================================
// UPDATE VERIFICATION
// ==========================================
async function updateVerificationStatus(
    id,
    verification_status
) {

    await pool.query(
        `
        UPDATE companies
        SET
            verification_status = ?,
            updated_at = NOW()
        WHERE id = ?
        `,
        [
            verification_status,
            id
        ]
    );

    return getCompanyById(id);
}


// ==========================================
// UPDATE ACTIVE STATUS
// ==========================================
async function updateActiveStatus(
    id,
    is_active
) {

    await pool.query(
        `
        UPDATE companies
        SET
            is_active = ?,
            updated_at = NOW()
        WHERE id = ?
        `,
        [
            is_active,
            id
        ]
    );

    return getCompanyById(id);
}


// ==========================================
// DELETE COMPANY
// ==========================================
async function deleteCompany(id) {

    const [result] = await pool.query(
        `
        DELETE FROM companies
        WHERE id = ?
        `,
        [id]
    );

    return result.affectedRows > 0;
}


// ==========================================
// CHECK OWNERSHIP
// ==========================================
async function checkCompanyOwnership(
    companyId,
    userId
) {

    const [rows] = await pool.query(
        `
        SELECT id
        FROM companies
        WHERE id = ?
        AND owner_user_id = ?
        LIMIT 1
        `,
        [
            companyId,
            userId
        ]
    );

    return rows.length > 0;
}


// ==========================================
// CHECK DUPLICATE COMPANY NAME
// ==========================================
async function checkCompanyName(
    companyName,
    excludeId = null
) {

    let sql = `
        SELECT id
        FROM companies
        WHERE company_name = ?
    `;

    const params = [
        companyName
    ];

    if (excludeId) {
        sql += ` AND id != ? `;
        params.push(excludeId);
    }

    sql += ` LIMIT 1 `;

    const [rows] = await pool.query(
        sql,
        params
    );

    return rows.length > 0;
}


// ==========================================
// EXPORT ALL FUNCTIONS
// ==========================================
module.exports = {
    getAllCompanies,
    getCompanyById,
    getCompanyByUserId,
    createCompany,
    updateCompany,
    updateVerificationStatus,
    updateActiveStatus,
    deleteCompany,
    checkCompanyOwnership,
    checkCompanyName
};