
const mysql = require("mysql2/promise");
require("dotenv").config();

const isLocalDatabase =
    process.env.DB_HOST === "localhost" ||
    process.env.DB_HOST === "127.0.0.1";

const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT) || 3306,

    // TiDB Public Endpoint requires TLS
    ssl: isLocalDatabase
        ? undefined
        : {
            minVersion: "TLSv1.2",
            rejectUnauthorized: true
        },

    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

async function testDatabaseConnection() {
    let connection;

    try {
        connection = await pool.getConnection();

        console.log("✅ MySQL/TiDB connected successfully!");
        console.log(`✅ Database: ${process.env.DB_NAME}`);
    } catch (error) {
        console.error("❌ Database connection failed!");
        console.error(error.message);
    } finally {
        if (connection) {
            connection.release();
        }
    }
}

module.exports = {
    pool,
    testDatabaseConnection
};
