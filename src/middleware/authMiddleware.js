const {
    verifyToken
} = require("../config/jwt");


// =====================================================
// AUTHENTICATE TOKEN
// =====================================================

function authenticateToken(req, res, next) {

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


        // Save decoded user
        req.user = decoded;


        console.log("======================================");
        console.log("✅ JWT VERIFIED");
        console.log("USER ID:", decoded.id);
        console.log("USER ROLE:", decoded.role);
        console.log("======================================");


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