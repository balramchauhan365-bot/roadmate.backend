
const { pool } = require("../config/db");

// ==========================================
// COMMON PAGINATION + FILTER HELPERS
// ==========================================
function getPagination(query) {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 100);

    return {
        page,
        limit,
        offset: (page - 1) * limit
    };
}

async function getPaginatedData(res, {
    table,
    select,
    where = [],
    params = [],
    orderBy = "created_at DESC",
    page,
    limit,
    offset,
    message
}) {
    const whereSQL = where.length
        ? `WHERE ${where.join(" AND ")}`
        : "";

    const [countRows] = await pool.query(
        `SELECT COUNT(*) AS total FROM ${table} ${whereSQL}`,
        params
    );

    const [rows] = await pool.query(
        `SELECT ${select}
         FROM ${table}
         ${whereSQL}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
    );

    const total = Number(countRows[0].total);

    return res.status(200).json({
        success: true,
        message,
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit)
        },
        count: rows.length,
        data: rows
    });
}

function addSearch(where, params, search, columns) {
    if (!search || !search.trim()) return;

    where.push(
        `(${columns.map(column => `${column} LIKE ?`).join(" OR ")})`
    );

    const keyword = `%${search.trim()}%`;
    columns.forEach(() => params.push(keyword));
}

// ==========================================
// ADMIN DASHBOARD
// ==========================================
const getDashboard = async (req, res) => {
    try {
        const tables = {
            total_users: "users",
            total_companies: "companies",
            total_drivers: "drivers",
            total_vehicles: "vehicles",
            total_freights: "freights",
            total_bilties: "bilties",
            total_assignments: "assignments",
            total_trips: "trips",
            total_documents: "documents",
            total_audit_logs: "audit_logs"
        };

        const dashboard = {};

        for (const [key, table] of Object.entries(tables)) {
            const [rows] = await pool.query(
                `SELECT COUNT(*) AS total FROM ${table}`
            );
            dashboard[key] = Number(rows[0].total);
        }

        const countQueries = {
            active_users: "SELECT COUNT(*) AS total FROM users WHERE is_active = 1",
            inactive_users: "SELECT COUNT(*) AS total FROM users WHERE is_active = 0",

            pending_companies: "SELECT COUNT(*) AS total FROM companies WHERE verification_status = 'PENDING'",
            verified_companies: "SELECT COUNT(*) AS total FROM companies WHERE verification_status = 'VERIFIED'",
            rejected_companies: "SELECT COUNT(*) AS total FROM companies WHERE verification_status = 'REJECTED'",

            pending_drivers: "SELECT COUNT(*) AS total FROM drivers WHERE verification_status = 'PENDING'",
            verified_drivers: "SELECT COUNT(*) AS total FROM drivers WHERE verification_status = 'VERIFIED'",
            rejected_drivers: "SELECT COUNT(*) AS total FROM drivers WHERE verification_status = 'REJECTED'",

            pending_vehicles: "SELECT COUNT(*) AS total FROM vehicles WHERE verification_status = 'PENDING'",
            verified_vehicles: "SELECT COUNT(*) AS total FROM vehicles WHERE verification_status = 'VERIFIED'",
            rejected_vehicles: "SELECT COUNT(*) AS total FROM vehicles WHERE verification_status = 'REJECTED'",

            pending_documents: "SELECT COUNT(*) AS total FROM documents WHERE verification_status = 'PENDING'",
            verified_documents: "SELECT COUNT(*) AS total FROM documents WHERE verification_status = 'VERIFIED'",
            rejected_documents: "SELECT COUNT(*) AS total FROM documents WHERE verification_status = 'REJECTED'"
        };

        for (const [key, sql] of Object.entries(countQueries)) {
            const [rows] = await pool.query(sql);
            dashboard[key] = Number(rows[0].total);
        }

        return res.status(200).json({
            success: true,
            message: "Admin dashboard fetched successfully",
            data: dashboard
        });

    } catch (error) {
        console.error("Admin Dashboard Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch admin dashboard",
            error: error.message
        });
    }
};

// ==========================================
// ADMIN - GET ALL USERS
// ==========================================
const getAllUsers = async (req, res) => {
    try {
        const { search = "", role = "", is_active = "", is_verified = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "first_name", "last_name", "email", "mobile"
        ]);

        if (role) {
            where.push("role = ?");
            params.push(role.toUpperCase());
        }

        if (is_active !== "") {
            if (!["0", "1"].includes(String(is_active))) {
                return res.status(400).json({ success: false, message: "is_active must be 0 or 1" });
            }
            where.push("is_active = ?");
            params.push(Number(is_active));
        }

        if (is_verified !== "") {
            if (!["0", "1"].includes(String(is_verified))) {
                return res.status(400).json({ success: false, message: "is_verified must be 0 or 1" });
            }
            where.push("is_verified = ?");
            params.push(Number(is_verified));
        }

        return await getPaginatedData(res, {
            table: "users",
            select: `id, role, first_name, last_name, email, mobile,
                     otp_verified, is_verified, is_active, last_login_at,
                     created_at, updated_at`,
            where, params, page, limit, offset,
            message: "Users fetched successfully"
        });
    } catch (error) {
        console.error("Admin Users Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch users", error: error.message });
    }
};

// ==========================================
// ADMIN - GET ALL COMPANIES
// ==========================================
const getAllCompanies = async (req, res) => {
    try {
        const { search = "", company_type = "", verification_status = "", is_active = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "c.company_name", "c.registration_number", "c.gst_number",
            "c.phone", "c.email", "c.city"
        ]);

        if (company_type) {
            where.push("c.company_type = ?");
            params.push(company_type.toUpperCase());
        }

        if (verification_status) {
            where.push("c.verification_status = ?");
            params.push(verification_status.toUpperCase());
        }

        if (is_active !== "") {
            if (!["0", "1"].includes(String(is_active))) {
                return res.status(400).json({ success: false, message: "is_active must be 0 or 1" });
            }
            where.push("c.is_active = ?");
            params.push(Number(is_active));
        }

        return await getPaginatedData(res, {
            table: "companies c LEFT JOIN users u ON c.owner_user_id = u.id",
            select: `c.*, u.first_name AS owner_first_name,
                     u.last_name AS owner_last_name, u.mobile AS owner_mobile,
                     u.email AS owner_email`,
            where, params, page, limit, offset,
            orderBy: "c.created_at DESC",
            message: "Companies fetched successfully"
        });
    } catch (error) {
        console.error("Admin Companies Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch companies", error: error.message });
    }
};

// ==========================================
// ADMIN - GET ALL DRIVERS
// ==========================================
const getAllDrivers = async (req, res) => {
    try {
        const { search = "", verification_status = "", availability_status = "", is_active = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "u.first_name", "u.last_name", "u.mobile",
            "d.license_number", "c.company_name"
        ]);

        if (verification_status) {
            where.push("d.verification_status = ?");
            params.push(verification_status.toUpperCase());
        }

        if (availability_status) {
            where.push("d.availability_status = ?");
            params.push(availability_status.toUpperCase());
        }

        if (is_active !== "") {
            if (!["0", "1"].includes(String(is_active))) {
                return res.status(400).json({ success: false, message: "is_active must be 0 or 1" });
            }
            where.push("d.is_active = ?");
            params.push(Number(is_active));
        }

        return await getPaginatedData(res, {
            table: "drivers d LEFT JOIN users u ON d.user_id = u.id LEFT JOIN companies c ON d.company_id = c.id",
            select: `d.*, u.first_name, u.last_name, u.email,
                     u.mobile, c.company_name`,
            where, params, page, limit, offset,
            orderBy: "d.created_at DESC",
            message: "Drivers fetched successfully"
        });
    } catch (error) {
        console.error("Admin Drivers Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch drivers", error: error.message });
    }
};

// ==========================================
// ADMIN - GET ALL VEHICLES
// ==========================================
const getAllVehicles = async (req, res) => {
    try {
        const { search = "", vehicle_type = "", verification_status = "", status = "", is_active = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "v.vehicle_number", "v.registration_number",
            "c.company_name", "u.first_name", "u.last_name"
        ]);

        if (vehicle_type) {
            where.push("v.vehicle_type = ?");
            params.push(vehicle_type.toUpperCase());
        }

        if (verification_status) {
            where.push("v.verification_status = ?");
            params.push(verification_status.toUpperCase());
        }

        if (status) {
            where.push("v.status = ?");
            params.push(status.toUpperCase());
        }

        if (is_active !== "") {
            if (!["0", "1"].includes(String(is_active))) {
                return res.status(400).json({ success: false, message: "is_active must be 0 or 1" });
            }
            where.push("v.is_active = ?");
            params.push(Number(is_active));
        }

        return await getPaginatedData(res, {
            table: "vehicles v LEFT JOIN companies c ON v.company_id = c.id LEFT JOIN drivers d ON v.driver_id = d.id LEFT JOIN users u ON d.user_id = u.id",
            select: `v.*, c.company_name, d.license_number,
                     u.first_name AS driver_first_name,
                     u.last_name AS driver_last_name,
                     u.mobile AS driver_mobile`,
            where, params, page, limit, offset,
            orderBy: "v.created_at DESC",
            message: "Vehicles fetched successfully"
        });
    } catch (error) {
        console.error("Admin Vehicles Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch vehicles", error: error.message });
    }
};

// ==========================================
// ADMIN - GET ALL FREIGHTS
// ==========================================
const getAllFreights = async (req, res) => {
    try {
        const { search = "", status = "", vehicle_type = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "f.freight_id", "f.goods_type", "c.company_name"
        ]);

        if (status) {
            where.push("f.status = ?");
            params.push(status.toUpperCase());
        }

        if (vehicle_type) {
            where.push("f.vehicle_type = ?");
            params.push(vehicle_type.toUpperCase());
        }

        return await getPaginatedData(res, {
            table: "freights f LEFT JOIN companies c ON f.company_id = c.id",
            select: `f.*, c.company_name`,
            where, params, page, limit, offset,
            orderBy: "f.created_at DESC",
            message: "Freights fetched successfully"
        });
    } catch (error) {
        console.error("Admin Freights Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch freights", error: error.message });
    }
};

// ==========================================
// ADMIN - GET ALL BILTIES
// ==========================================
const getAllBilties = async (req, res) => {
    try {
        const { search = "", status = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "b.bilty_number", "b.consignor_name",
            "b.consignee_name", "b.goods_type"
        ]);

        if (status) {
            where.push("b.status = ?");
            params.push(status.toUpperCase());
        }

        return await getPaginatedData(res, {
            table: "bilties b LEFT JOIN companies c ON b.company_id = c.id",
            select: `b.*, c.company_name`,
            where, params, page, limit, offset,
            orderBy: "b.created_at DESC",
            message: "Bilties fetched successfully"
        });
    } catch (error) {
        console.error("Admin Bilties Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch bilties", error: error.message });
    }
};

// ==========================================
// ADMIN - GET ALL ASSIGNMENTS
// ==========================================
const getAllAssignments = async (req, res) => {
    try {
        const { search = "", status = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "f.freight_id", "v.vehicle_number",
            "d.license_number", "u.first_name", "u.last_name"
        ]);

        if (status) {
            where.push("a.status = ?");
            params.push(status.toUpperCase());
        }

        return await getPaginatedData(res, {
            table: "assignments a LEFT JOIN freights f ON a.freight_id = f.id LEFT JOIN drivers d ON a.driver_id = d.id LEFT JOIN users u ON d.user_id = u.id LEFT JOIN vehicles v ON a.vehicle_id = v.id",
            select: `a.*, f.freight_id AS freight_number,
                     v.vehicle_number, d.license_number,
                     u.first_name AS driver_first_name,
                     u.last_name AS driver_last_name`,
            where, params, page, limit, offset,
            orderBy: "a.created_at DESC",
            message: "Assignments fetched successfully"
        });
    } catch (error) {
        console.error("Admin Assignments Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch assignments", error: error.message });
    }
};

// ==========================================
// ADMIN - VERIFY COMPANY / DRIVER / VEHICLE
// ==========================================
async function updateVerification(req, res, table, entityName) {
    try {
        const { id } = req.params;
        const { verification_status } = req.body;

        const allowed = ["PENDING", "VERIFIED", "REJECTED"];

        if (!allowed.includes(verification_status)) {
            return res.status(400).json({
                success: false,
                message: "verification_status must be PENDING, VERIFIED or REJECTED"
            });
        }

        const [existing] = await pool.query(
            `SELECT id, verification_status FROM ${table} WHERE id = ?`,
            [id]
        );

        if (!existing.length) {
            return res.status(404).json({
                success: false,
                message: `${entityName} not found`
            });
        }

        const oldStatus = existing[0].verification_status;

        await pool.query(
            `UPDATE ${table} SET verification_status = ? WHERE id = ?`,
            [verification_status, id]
        );

        try {
            await pool.query(
                `INSERT INTO audit_logs
                 (id, actor_user_id, action, entity_type, entity_id, old_values, new_values, ip_address, user_agent)
                 VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    req.user.id,
                    `${entityName.toUpperCase()}_VERIFICATION_UPDATED`,
                    entityName.toUpperCase(),
                    id,
                    JSON.stringify({ verification_status: oldStatus }),
                    JSON.stringify({ verification_status }),
                    req.ip,
                    req.get("user-agent") || null
                ]
            );
        } catch (auditError) {
            console.error("Verification audit log could not be saved:", auditError.message);
        }

        return res.status(200).json({
            success: true,
            message: `${entityName} verification status updated successfully`,
            data: {
                id,
                old_status: oldStatus,
                new_status: verification_status
            }
        });

    } catch (error) {
        console.error(`Admin ${entityName} Verification Error:`, error);
        return res.status(500).json({
            success: false,
            message: `Failed to update ${entityName} verification`,
            error: error.message
        });
    }
}

const verifyCompany = (req, res) =>
    updateVerification(req, res, "companies", "Company");

const verifyDriver = (req, res) =>
    updateVerification(req, res, "drivers", "Driver");

const verifyVehicle = (req, res) =>
    updateVerification(req, res, "vehicles", "Vehicle");

// ==========================================
// ADMIN - GET AUDIT LOGS
// ==========================================
const getAuditLogs = async (req, res) => {
    try {
        const { search = "", action = "", entity_type = "" } = req.query;
        const { page, limit, offset } = getPagination(req.query);

        const where = [];
        const params = [];

        addSearch(where, params, search, [
            "a.action", "a.entity_type", "a.entity_id", "u.first_name",
            "u.last_name", "u.mobile"
        ]);

        if (action) {
            where.push("a.action = ?");
            params.push(action);
        }

        if (entity_type) {
            where.push("a.entity_type = ?");
            params.push(entity_type.toUpperCase());
        }

        return await getPaginatedData(res, {
            table: "audit_logs a LEFT JOIN users u ON a.actor_user_id = u.id",
            select: `a.*, u.first_name AS actor_first_name,
                     u.last_name AS actor_last_name, u.mobile AS actor_mobile`,
            where, params, page, limit, offset,
            orderBy: "a.created_at DESC",
            message: "Audit logs fetched successfully"
        });
    } catch (error) {
        console.error("Admin Audit Logs Error:", error);
        return res.status(500).json({ success: false, message: "Failed to fetch audit logs", error: error.message });
    }
};

// ==========================================
// ADMIN - REPORTS
// ==========================================
const getReports = async (req, res) => {
    try {
        const reportQueries = {
            users_by_role: `
                SELECT role, COUNT(*) AS total
                FROM users GROUP BY role
            `,
            companies_by_type: `
                SELECT company_type, COUNT(*) AS total
                FROM companies GROUP BY company_type
            `,
            companies_by_verification: `
                SELECT verification_status, COUNT(*) AS total
                FROM companies GROUP BY verification_status
            `,
            drivers_by_verification: `
                SELECT verification_status, COUNT(*) AS total
                FROM drivers GROUP BY verification_status
            `,
            vehicles_by_verification: `
                SELECT verification_status, COUNT(*) AS total
                FROM vehicles GROUP BY verification_status
            `,
            freights_by_status: `
                SELECT status, COUNT(*) AS total
                FROM freights GROUP BY status
            `,
            assignments_by_status: `
                SELECT status, COUNT(*) AS total
                FROM assignments GROUP BY status
            `,
            bilties_by_status: `
                SELECT status, COUNT(*) AS total
                FROM bilties GROUP BY status
            `,
            trips_by_status: `
                SELECT status, COUNT(*) AS total
                FROM trips GROUP BY status
            `,
            documents_by_verification: `
                SELECT verification_status, COUNT(*) AS total
                FROM documents GROUP BY verification_status
            `
        };

        const reports = {};

        for (const [key, sql] of Object.entries(reportQueries)) {
            const [rows] = await pool.query(sql);
            reports[key] = rows;
        }

        return res.status(200).json({
            success: true,
            message: "Admin reports fetched successfully",
            data: reports
        });

    } catch (error) {
        console.error("Admin Reports Error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch admin reports",
            error: error.message
        });
    }
};

module.exports = {
    getDashboard,
    getAllUsers,
    getAllCompanies,
    getAllDrivers,
    getAllVehicles,
    getAllFreights,
    getAllBilties,
    getAllAssignments,
    verifyCompany,
    verifyDriver,
    verifyVehicle,
    getAuditLogs,
    getReports
};
