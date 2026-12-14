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


function generateRefreshToken(payload) {
    return jwt.sign(
        { ...payload, typ: "refresh" },
        JWT_SECRET + ":refresh",
        { expiresIn: "30d" }
    );
}

function verifyRefreshToken(token) {
    const decoded = jwt.verify(token, JWT_SECRET + ":refresh");
    if (decoded.typ !== "refresh") throw new Error("Not a refresh token");
    return decoded;
}

module.exports = {
    generateToken,
    verifyToken,
    generateRefreshToken,
    verifyRefreshToken
};