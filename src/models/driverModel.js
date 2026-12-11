const { pool } = require("../config/db");

// =====================================================
// GET ALL DRIVERS
// =====================================================
async function getAllDrivers({
    user,
    search,
    verification_status,
    availability_status
}) {
    let sql = `
        SELECT
            d.id,
            d.user_id,
            d.company_id,
            d.license_number,
            d.license_expiry,
            d.date_of_birth,
            d.address,
            d.city,
            d.state,
            d.verification_status,
            d.availability_status,
            d.preferred_routes,
            d.preferred_regions,
            d.is_active,
            d.created_at,
            d.updated_at,

            u.first_name,
            u.last_name,
            u.email,
            u.mobile,
            u.role,

            c.company_name,
            c.company_type,
            c.owner_user_id

        FROM drivers d

        INNER JOIN users u
            ON u.id = d.user_id

        INNER JOIN companies c
            ON c.id = d.company_id

        WHERE 1 = 1
    `;

    const params = [];

    // =================================================
    // TRANSPORTER
    // Only own company drivers
    // =================================================
    if (user.role === "TRANSPORTER") {
        sql += `
            AND c.owner_user_id = ?
        `;

        params.push(user.id);
    }

    // =================================================
    // DRIVER
    // Only own driver profile
    // =================================================
    if (user.role === "DRIVER") {
        sql += `
            AND d.user_id = ?
        `;

        params.push(user.id);
    }

    // =================================================
    // SEARCH
    // =================================================
    if (search) {
        sql += `
            AND (
                d.license_number LIKE ?
                OR u.first_name LIKE ?
                OR u.last_name LIKE ?
                OR u.mobile LIKE ?
                OR c.company_name LIKE ?
            )
        `;

        const value = `%${search}%`;

        params.push(
            value,
            value,
            value,
            value,
            value
        );
    }

    // =================================================
    // VERIFICATION FILTER
    // =================================================
    if (verification_status) {
        sql += `
            AND d.verification_status = ?
        `;

        params.push(verification_status);
    }

    // =================================================
    // AVAILABILITY FILTER
    // =================================================
    if (availability_status) {
        sql += `
            AND d.availability_status = ?
        `;

        params.push(availability_status);
    }

    sql += `
        ORDER BY d.created_at DESC
    `;

    const [rows] = await pool.query(
        sql,
        params
    );

    return rows;
}


// =====================================================
// GET DRIVER BY ID OR USER ID
// =====================================================
// IMPORTANT:
// This accepts:
// 1. drivers.id
// 2. users.id
//
// So PUT /drivers/:id can receive either ID.
// =====================================================
async function getDriverById(id) {

    const [rows] = await pool.query(
        `
        SELECT
            d.id,
            d.user_id,
            d.company_id,
            d.license_number,
            d.license_expiry,
            d.date_of_birth,
            d.address,
            d.city,
            d.state,
            d.verification_status,
            d.availability_status,
            d.preferred_routes,
            d.preferred_regions,
            d.is_active,
            d.created_at,
            d.updated_at,

            u.first_name,
            u.last_name,
            u.email,
            u.mobile,
            u.role,
            u.is_verified AS user_is_verified,

            c.company_name,
            c.company_type,
            c.owner_user_id

        FROM drivers d

        INNER JOIN users u
            ON u.id = d.user_id

        INNER JOIN companies c
            ON c.id = d.company_id

        WHERE
            d.id = ?
            OR d.user_id = ?

        LIMIT 1
        `,
        [
            id,
            id
        ]
    );

    return rows[0] || null;
}


// =====================================================
// GET DRIVER BY USER ID
// =====================================================
async function getDriverByUserId(userId) {

    const [rows] = await pool.query(
        `
        SELECT
            d.id,
            d.user_id,
            d.company_id,
            d.license_number,
            d.license_expiry,
            d.date_of_birth,
            d.address,
            d.city,
            d.state,
            d.verification_status,
            d.availability_status,
            d.preferred_routes,
            d.preferred_regions,
            d.is_active,
            d.created_at,
            d.updated_at,

            u.first_name,
            u.last_name,
            u.email,
            u.mobile,
            u.role,

            c.company_name,
            c.company_type,
            c.owner_user_id

        FROM drivers d

        INNER JOIN users u
            ON u.id = d.user_id

        INNER JOIN companies c
            ON c.id = d.company_id

        WHERE d.user_id = ?

        LIMIT 1
        `,
        [
            userId
        ]
    );

    return rows[0] || null;
}


// =====================================================
// CREATE DRIVER
// =====================================================
async function createDriver(data) {

    const {
        user_id,
        company_id,
        license_number,
        license_expiry,
        date_of_birth,
        address,
        city,
        state,
        preferred_routes,
        preferred_regions
    } = data;

    const [result] = await pool.query(
        `
        INSERT INTO drivers
        (
            id,
            user_id,
            company_id,
            license_number,
            license_expiry,
            date_of_birth,
            address,
            city,
            state,
            verification_status,
            availability_status,
            preferred_routes,
            preferred_regions,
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
            'PENDING',
            'OFFLINE',
            ?,
            ?,
            1,
            NOW(),
            NOW()
        )
        `,
        [
            user_id,
            company_id,
            license_number,
            license_expiry || null,
            date_of_birth || null,
            address || null,
            city || null,
            state || null,
            preferred_routes || null,
            preferred_regions || null
        ]
    );

    return result;
}


// =====================================================
// UPDATE DRIVER
// =====================================================
async function updateDriver(
    id,
    data
) {

    const allowedFields = [
        "license_number",
        "license_expiry",
        "date_of_birth",
        "address",
        "city",
        "state",
        "preferred_routes",
        "preferred_regions"
    ];

    const fields = [];
    const values = [];

    for (const field of allowedFields) {

        if (
            Object.prototype.hasOwnProperty.call(
                data,
                field
            )
        ) {

            fields.push(
                `${field} = ?`
            );

            values.push(
                data[field] ?? null
            );
        }
    }

    if (fields.length === 0) {
        return false;
    }

    fields.push(
        "updated_at = NOW()"
    );

    values.push(id);

    await pool.query(
        `
        UPDATE drivers
        SET ${fields.join(", ")}
        WHERE id = ?
        `,
        values
    );

    return true;
}


// =====================================================
// UPDATE AVAILABILITY
// =====================================================
async function updateAvailability(
    id,
    availability_status
) {

    await pool.query(
        `
        UPDATE drivers

        SET
            availability_status = ?,
            updated_at = NOW()

        WHERE id = ?
        `,
        [
            availability_status,
            id
        ]
    );
}


// =====================================================
// UPDATE VERIFICATION
// =====================================================
async function updateVerification(
    id,
    verification_status
) {

    await pool.query(
        `
        UPDATE drivers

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
}


// =====================================================
// UPDATE ACTIVE STATUS
// =====================================================
async function updateActiveStatus(
    id,
    is_active
) {

    await pool.query(
        `
        UPDATE drivers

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
}


// =====================================================
// DELETE DRIVER
// =====================================================
async function deleteDriver(id) {

    await pool.query(
        `
        DELETE FROM drivers
        WHERE id = ?
        `,
        [
            id
        ]
    );
}


// =====================================================
// CHECK COMPANY OWNERSHIP
// =====================================================
async function checkCompanyOwnership(
    companyId,
    userId
) {

    const [rows] = await pool.query(
        `
        SELECT id

        FROM companies

        WHERE
            id = ?
            AND owner_user_id = ?
            AND is_active = 1

        LIMIT 1
        `,
        [
            companyId,
            userId
        ]
    );

    return rows.length > 0;
}


// =====================================================
// CHECK DRIVER OWNERSHIP
// =====================================================
async function checkDriverOwnership(
    driverId,
    userId
) {

    const [rows] = await pool.query(
        `
        SELECT d.id

        FROM drivers d

        INNER JOIN companies c
            ON c.id = d.company_id

        WHERE
            d.id = ?
            AND c.owner_user_id = ?

        LIMIT 1
        `,
        [
            driverId,
            userId
        ]
    );

    return rows.length > 0;
}


// =====================================================
// EXPORT
// =====================================================
module.exports = {

    getAllDrivers,

    getDriverById,

    getDriverByUserId,

    createDriver,

    updateDriver,

    updateAvailability,

    updateVerification,

    updateActiveStatus,

    deleteDriver,

    checkCompanyOwnership,

    checkDriverOwnership
};