const jwt = require("jsonwebtoken");

require("dotenv").config();

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
    throw new Error(
        "JWT_SECRET is missing in .env file"
    );
}


// ==========================================
// GENERATE ACCESS TOKEN
// ==========================================
function generateToken(payload) {

    return jwt.sign(
        payload,
        JWT_SECRET,
        {
            expiresIn: "24h"
        }
    );
}


// ==========================================
// VERIFY TOKEN
// ==========================================
function verifyToken(token) {

    return jwt.verify(
        token,
        JWT_SECRET
    );
}


module.exports = {
    generateToken,
    verifyToken
};