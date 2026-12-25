const bcrypt = require("bcryptjs");

const {
    findUserByMobile,
    findUserByEmail,
    createUser,
    updateLastLogin
} = require("../models/userModel");

const {
    generateToken,
    generateRefreshToken
} = require("../config/jwt");


// ======================================
// REGISTER
// ======================================
async function register(req, res) {
    try {

        const {
            first_name,
            last_name,
            mobile,
            email,
            password,
            role
        } = req.body;


        // ======================================
        // REQUIRED FIELDS
        // ======================================
        if (
            !first_name ||
            !mobile ||
            !password ||
            !role
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "first_name, mobile, password and role are required"
            });
        }


        // ======================================
        // ALLOWED ROLES
        // ======================================
        const allowedRoles = [
            "TRANSPORTER",
            "BROKER", "USER",
            "DRIVER"
        ];

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                success: false,
                message: "Invalid role"
            });
        }


        // ======================================
        // BASIC INPUT VALIDATION
        // ======================================
        if (!/^\+?\d{10,15}$/.test(String(mobile).trim())) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid mobile number (10 to 15 digits)"
            });
        }

        if (String(password).length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 8 characters"
            });
        }

        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address"
            });
        }

        // ======================================
        // CHECK MOBILE
        // ======================================
        const existingMobile =
            await findUserByMobile(mobile);

        if (existingMobile) {
            return res.status(409).json({
                success: false,
                message: "Mobile number already registered"
            });
        }


        // ======================================
        // CHECK EMAIL
        // ======================================
        if (email) {

            const existingEmail =
                await findUserByEmail(email);

            if (existingEmail) {
                return res.status(409).json({
                    success: false,
                    message: "Email already registered"
                });
            }
        }


        // ======================================
        // PASSWORD HASH
        // ======================================
        const password_hash =
            await bcrypt.hash(password, 10);


        // ======================================
        // CREATE USER
        // ======================================
        const user = await createUser({
            first_name,
            last_name: last_name || null,
            mobile,
            email: email || null,
            password_hash,
            role
        });


        // ======================================
        // GENERATE JWT
        // ======================================
        const token = generateToken({
            id: user.id,
            role: user.role
        });


        // ======================================
        // RESPONSE
        // ======================================
        return res.status(201).json({
            success: true,
            message: "User registered successfully",

            user: {
                id: user.id,
                first_name: user.first_name,
                last_name: user.last_name,
                email: user.email,
                mobile: user.mobile,
                role: user.role,
                otp_verified: user.otp_verified,
                is_verified: user.is_verified,
                is_active: user.is_active
            },

            token,
            refresh_token: generateRefreshToken({ id: user.id, role: user.role })
        });

    } catch (error) {

        console.error("=================================");
        console.error("REGISTER ERROR");
        console.error("=================================");
        console.error(error);

        return res.status(500).json({
            success: false,
            message: "Registration failed",
            error: error.message
        });
    }
}


// ======================================
// LOGIN
// ======================================
async function login(req, res) {
    try {

        const {
            mobile,
            password
        } = req.body;


        // ======================================
        // VALIDATION
        // ======================================
        if (!mobile || !password) {
            return res.status(400).json({
                success: false,
                message:
                    "mobile and password are required"
            });
        }


        // ======================================
        // FIND USER
        // ======================================
        const user =
            await findUserByMobile(mobile);

        if (!user) {
            return res.status(401).json({
                success: false,
                message:
                    "Invalid mobile or password"
            });
        }


        // ======================================
        // CHECK ACTIVE STATUS
        // ======================================
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                message:
                    "User account is inactive"
            });
        }


        // ======================================
        // CHECK PASSWORD
        // ======================================
        const passwordMatch =
            await bcrypt.compare(
                password,
                user.password_hash
            );

        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message:
                    "Invalid mobile or password"
            });
        }


        // ======================================
        // UPDATE LAST LOGIN
        // ======================================
        await updateLastLogin(user.id);


        // ======================================
        // GENERATE JWT
        // ======================================
        const token = generateToken({
            id: user.id,
            role: user.role
        });


        // ======================================
        // RESPONSE
        // ======================================
        return res.json({
            success: true,
            message: "Login successful",

            user: {
                id: user.id,
                first_name: user.first_name,
                last_name: user.last_name,
                email: user.email,
                mobile: user.mobile,
                role: user.role,
                otp_verified: user.otp_verified,
                is_verified: user.is_verified,
                is_active: user.is_active,
                last_login_at: new Date()
            },

            token,
            refresh_token: generateRefreshToken({ id: user.id, role: user.role })
        });

    } catch (error) {

        console.error("=================================");
        console.error("LOGIN ERROR");
        console.error("=================================");
        console.error(error);

        return res.status(500).json({
            success: false,
            message: "Login failed",
            error: error.message
        });
    }
}


module.exports = {
    register,
    login
};