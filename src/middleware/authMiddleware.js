const {
    verifyToken
} = require("../config/jwt");


const { pool } = require("../config/db");
const userCache = new Map(); // id -> { at, row } (15 second cache)
async function activeUser(id) {
    const hit = userCache.get(id);
    if (hit && Date.now() - hit.at < 15000) return hit.row;
    const [rows] = await pool.query("SELECT id, role, is_active FROM users WHERE id = ? LIMIT 1", [id]);
    const row = rows[0] || null;
    userCache.set(id, { at: Date.now(), row });
    return row;
}

// =====================================================
// AUTHENTICATE TOKEN
// =====================================================

const USER_ALLOWED = /^\/api\/v1\/(requirements|notifications|users\/me|rides\/(search|bookings|[^/]+\/book))(\/|$)/i;

async function authenticateToken(req, res, next) {

    try {

        const authHeader = req.headers.authorization;


        // No Authorization header
        if (!authHeader) {

            return res.status(401).json({
                success: false,
                message: "Authorization token is required"
            });

        }


        // Expected:
        // Bearer TOKEN

        const parts = authHeader.trim().split(/\s+/);


        if (
            parts.length !== 2 ||
            parts[0].toLowerCase() !== "bearer"
        ) {

            return res.status(401).json({
                success: false,
                message: "Invalid authorization format. Use: Bearer <token>"
            });

        }


        const token = parts[1];


        if (!token) {

            return res.status(401).json({
                success: false,
                message: "Token is missing"
            });

        }


        // Verify JWT
        const decoded = verifyToken(token);


        // Reject deactivated users and keep the role in sync with the database
        const live = await activeUser(decoded.id);
        if (!live || !live.is_active) {
            return res.status(401).json({ success: false, message: "Account is inactive or no longer exists" });
        }
        decoded.role = live.role;
        req.user = decoded;
        if (decoded.role === "USER" && !USER_ALLOWED.test(req.originalUrl.split("?")[0])) {
            return res.status(403).json({ success: false, message: "You do not have permission to access this resource" });
        }

        next();

    } catch (error) {

        console.error("======================================");
        console.error("❌ JWT VERIFICATION ERROR");
        console.error("NAME:", error.name);
        console.error("MESSAGE:", error.message);
        console.error("======================================");


        if (error.name === "TokenExpiredError") {

            return res.status(401).json({
                success: false,
                message: "Token expired. Please login again."
            });

        }


        if (error.name === "JsonWebTokenError") {

            return res.status(401).json({
                success: false,
                message: "Invalid token"
            });

        }


        return res.status(401).json({
            success: false,
            message: "Authentication failed"
        });

    }

}


// =====================================================
// ROLE AUTHORIZATION
// =====================================================

function authorizeRoles(...allowedRoles) {

    return (req, res, next) => {

        if (!req.user) {

            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });

        }


        console.log("======================================");
        console.log("🔐 AUTHORIZATION CHECK");
        console.log("USER ID:", req.user.id);
        console.log("USER ROLE:", req.user.role);
        console.log("ALLOWED ROLES:", allowedRoles);
        console.log("======================================");


        // Normalize role
        const userRole =
            String(req.user.role || "")
                .trim()
                .toUpperCase();


        const roles =
            allowedRoles.map(role =>
                String(role)
                    .trim()
                    .toUpperCase()
            );


        if (!roles.includes(userRole)) {

            console.log("❌ ACCESS DENIED");
            console.log(
                `User role "${userRole}" is not allowed`
            );


            return res.status(403).json({
                success: false,
                message: "You do not have permission to access this resource",
                user_role: userRole,
                allowed_roles: roles
            });

        }


        console.log("✅ ACCESS GRANTED");


        next();

    };

}


module.exports = {
    authenticateToken,
    authorizeRoles
};