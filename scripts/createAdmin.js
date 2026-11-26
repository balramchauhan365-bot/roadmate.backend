
const bcrypt = require("bcryptjs");

const {
    pool
} = require("../src/config/db");

const {
    findUserByMobile,
    findUserByEmail,
    createUser
} = require("../src/models/userModel");

require("dotenv").config();

async function createAdmin() {
    const first_name = process.env.ADMIN_FIRST_NAME?.trim();
    const mobile = process.env.ADMIN_MOBILE?.trim();
    const email = process.env.ADMIN_EMAIL?.trim() || null;
    const password = process.env.ADMIN_PASSWORD;

    if (!first_name || !mobile || !password) {
        throw new Error(
            "Admin name, mobile and password are required."
        );
    }

    if (password.length < 12) {
        throw new Error(
            "Use an admin password of at least 12 characters."
        );
    }

    const existingMobile = await findUserByMobile(mobile);

    if (existingMobile) {
        throw new Error(
            "This mobile number already exists. Use a new mobile number; no account was changed."
        );
    }

    if (email) {
        const existingEmail = await findUserByEmail(email);

        if (existingEmail) {
            throw new Error(
                "This email already exists. Use another email or leave it blank."
            );
        }
    }

    const password_hash = await bcrypt.hash(password, 12);

    const admin = await createUser({
        first_name,
        last_name: null,
        mobile,
        email,
        password_hash,
        role: "ADMIN"
    });

    if (!admin || admin.role !== "ADMIN") {
        throw new Error("Admin account creation could not be confirmed.");
    }

    console.log("\nAdmin account created successfully!");
    console.log("Admin ID:", admin.id);
    console.log("Mobile:", admin.mobile);
    console.log("Role:", admin.role);
    console.log("Now log in through the existing auth API.");
}

createAdmin()
    .catch((error) => {
        console.error("\nAdmin setup failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });
