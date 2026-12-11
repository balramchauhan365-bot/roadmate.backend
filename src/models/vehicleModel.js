const { pool } = require("../config/db");

/**
 * Get all vehicles
 */
async function getAllVehicles({ user, search, vehicle_type, status, verification_status }) {
    let query = `
        SELECT
            v.*,
            c.company_name,
            d.id AS driver_profile_id,
            u.first_name AS driver_first_name,
            u.last_name AS driver_last_name,
            u.mobile AS driver_mobile
        FROM vehicles v
        INNER JOIN companies c
            ON c.id = v.company_id
        LEFT JOIN drivers d
            ON d.id = v.driver_id
        LEFT JOIN users u
            ON u.id = d.user_id
        WHERE 1 = 1
    `;

    const params = [];

    // TRANSPORTER can see only own company vehicles
    if (user.role === "TRANSPORTER") {
        query += ` AND c.owner_user_id = ?`;
        params.push(user.id);
    }

    // DRIVER can see vehicles assigned to himself
    if (user.role === "DRIVER") {
        query += ` AND d.user_id = ?`;
        params.push(user.id);
    }

    if (search) {
        query += `
            AND (
                v.vehicle_number LIKE ?
                OR v.registration_number LIKE ?
                OR c.company_name LIKE ?
                OR u.first_name LIKE ?
                OR u.last_name LIKE ?
            )
        `;

        const searchValue = `%${search}%`;

        params.push(
            searchValue,
            searchValue,
            searchValue,
            searchValue,
            searchValue
        );
    }

    if (vehicle_type) {
        query += ` AND v.vehicle_type = ?`;
        params.push(vehicle_type);
    }

    if (status) {
        query += ` AND v.status = ?`;
        params.push(status);
    }

    if (verification_status) {
        query += ` AND v.verification_status = ?`;
        params.push(verification_status);
    }

    query += ` ORDER BY v.created_at DESC`;

    const [rows] = await pool.query(query, params);

    return rows;
}


/**
 * Get vehicle by ID
 */
async function getVehicleById(id) {
    const [rows] = await pool.query(
        `
        SELECT
            v.*,
            c.company_name,
            c.owner_user_id,
            d.id AS driver_profile_id,
            d.user_id AS driver_user_id,
            u.first_name AS driver_first_name,
            u.last_name AS driver_last_name,
            u.mobile AS driver_mobile
        FROM vehicles v
        INNER JOIN companies c
            ON c.id = v.company_id
        LEFT JOIN drivers d
            ON d.id = v.driver_id
        LEFT JOIN users u
            ON u.id = d.user_id
        WHERE v.id = ?
        LIMIT 1
        `,
        [id]
    );

    return rows[0] || null;
}


/**
 * Get vehicle by vehicle number
 */
async function getVehicleByNumber(vehicle_number) {
    const [rows] = await pool.query(
        `
        SELECT *
        FROM vehicles
        WHERE vehicle_number = ?
        LIMIT 1
        `,
        [vehicle_number]
    );

    return rows[0] || null;
}


/**
 * Create vehicle
 */
async function createVehicle(data) {
    const {
        company_id,
        driver_id,
        vehicle_number,
        vehicle_type,
        capacity,
        capacity_unit,
        registration_number,
        registration_expiry,
        insurance_number,
        insurance_expiry,
        fitness_expiry,
        permit_expiry
    } = data;

    const [result] = await pool.query(
        `
        INSERT INTO vehicles
        (
            id,
            company_id,
            driver_id,
            vehicle_number,
            vehicle_type,
            capacity,
            capacity_unit,
            registration_number,
            registration_expiry,
            insurance_number,
            insurance_expiry,
            fitness_expiry,
            permit_expiry,
            verification_status,
            status,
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
            'ACTIVE_AVAILABLE',
            1,
            NOW(),
            NOW()
        )
        `,
        [
            company_id,
            driver_id || null,
            vehicle_number,
            vehicle_type,
            capacity || null,
            capacity_unit || "KG",
            registration_number || null,
            registration_expiry || null,
            insurance_number || null,
            insurance_expiry || null,
            fitness_expiry || null,
            permit_expiry || null
        ]
    );

    return result;
}


/**
 * Update vehicle
 */
async function updateVehicle(id, data) {
    const allowedFields = [
        "driver_id",
        "vehicle_number",
        "vehicle_type",
        "capacity",
        "capacity_unit",
        "registration_number",
        "registration_expiry",
        "insurance_number",
        "insurance_expiry",
        "fitness_expiry",
        "permit_expiry"
    ];

    const fields = [];
    const values = [];

    for (const field of allowedFields) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
            fields.push(`${field} = ?`);
            values.push(data[field] === "" ? null : data[field]);
        }
    }

    if (fields.length === 0) {
        return false;
    }

    values.push(id);

    const [result] = await pool.query(
        `
        UPDATE vehicles
        SET
            ${fields.join(", ")},
            updated_at = NOW()
        WHERE id = ?
        `,
        values
    );

    return result.affectedRows > 0;
}


/**
 * Update vehicle status
 */
async function updateVehicleStatus(id, status) {
    const [result] = await pool.query(
        `
        UPDATE vehicles
        SET
            status = ?,
            updated_at = NOW()
        WHERE id = ?
        `,
        [status, id]
    );

    return result.affectedRows > 0;
}


/**
 * Update verification status
 */
async function updateVerificationStatus(id, verification_status) {
    const [result] = await pool.query(
        `
        UPDATE vehicles
        SET
            verification_status = ?,
            updated_at = NOW()
        WHERE id = ?
        `,
        [verification_status, id]
    );

    return result.affectedRows > 0;
}


/**
 * Update active status
 */
async function updateActiveStatus(id, is_active) {
    const [result] = await pool.query(
        `
        UPDATE vehicles
        SET
            is_active = ?,
            updated_at = NOW()
        WHERE id = ?
        `,
        [is_active, id]
    );

    return result.affectedRows > 0;
}


/**
 * Delete vehicle
 */
async function deleteVehicle(id) {
    const [result] = await pool.query(
        `
        DELETE FROM vehicles
        WHERE id = ?
        `,
        [id]
    );

    return result.affectedRows > 0;
}


/**
 * Check company ownership
 */
async function checkCompanyOwnership(company_id, user_id) {
    const [rows] = await pool.query(
        `
        SELECT id
        FROM companies
        WHERE id = ?
          AND owner_user_id = ?
          AND is_active = 1
        LIMIT 1
        `,
        [company_id, user_id]
    );

    return rows.length > 0;
}


/**
 * Check vehicle ownership for transporter
 */
async function checkVehicleOwnership(vehicle_id, user_id) {
    const [rows] = await pool.query(
        `
        SELECT
            v.id,
            v.company_id,
            c.owner_user_id
        FROM vehicles v
        INNER JOIN companies c
            ON c.id = v.company_id
        WHERE v.id = ?
          AND c.owner_user_id = ?
        LIMIT 1
        `,
        [vehicle_id, user_id]
    );

    return rows[0] || null;
}


/**
 * Check driver owns driver profile
 */
async function checkDriverOwnership(vehicle_id, user_id) {
    const [rows] = await pool.query(
        `
        SELECT
            v.id
        FROM vehicles v
        INNER JOIN drivers d
            ON d.id = v.driver_id
        WHERE v.id = ?
          AND d.user_id = ?
        LIMIT 1
        `,
        [vehicle_id, user_id]
    );

    return rows.length > 0;
}


/**
 * Check driver exists
 */
async function checkDriverExists(driver_id) {
    const [rows] = await pool.query(
        `
        SELECT
            d.id,
            d.user_id,
            d.company_id,
            d.verification_status,
            d.is_active
        FROM drivers d
        WHERE d.id = ?
        LIMIT 1
        `,
        [driver_id]
    );

    return rows[0] || null;
}


module.exports = {
    getAllVehicles,
    getVehicleById,
    getVehicleByNumber,
    createVehicle,
    updateVehicle,
    updateVehicleStatus,
    updateVerificationStatus,
    updateActiveStatus,
    deleteVehicle,
    checkCompanyOwnership,
    checkVehicleOwnership,
    checkDriverOwnership,
    checkDriverExists
};