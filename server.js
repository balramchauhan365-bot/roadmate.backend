
const express = require("express");
const cors = require("cors");

require("dotenv").config();

const { testDatabaseConnection } = require("./src/config/db");
const { ensureSchema } = require("./src/config/ensureSchema");

// ==========================================
// ROUTES
// ==========================================
const authRoutes = require("./src/routes/authRoutes");
const userRoutes = require("./src/routes/userRoutes");
const companyRoutes = require("./src/routes/companyRoutes");
const auditRoutes = require("./src/routes/auditRoutes");
const driverRoutes = require("./src/routes/driverRoutes");
const vehicleRoutes = require("./src/routes/vehicleRoutes");
const documentRoutes = require("./src/routes/documentRoutes");
const freightRoutes = require("./src/routes/freightRoutes");
const biltyRoutes = require("./src/routes/biltyRoutes");
const assignmentRoutes = require("./src/routes/assignmentRoutes");
const tripRoutes = require("./src/routes/tripRoutes");
const adminRoutes = require("./src/routes/adminRoutes");
const locationRoutes = require("./src/routes/locationRoutes");
const paymentRoutes = require("./src/routes/paymentRoutes");
const notificationRoutes = require("./src/routes/notificationRoutes");
const vendorRoutes = require("./src/routes/vendorRoutes");
const app = express();

// ==========================================
// MIDDLEWARE
// ==========================================
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

// Render and most hosts sit behind a proxy
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// CORS_ORIGINS="https://a.com,https://b.com" restricts browsers; empty = allow all (mobile apps are unaffected)
const allowedOrigins = (process.env.CORS_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
app.use(express.json({ limit: "1mb" }));

// Brute-force protection on login/register/refresh
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT) || 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many attempts. Please try again in a few minutes." }
});
app.use("/api/v1/auth", authLimiter);

app.use(
    express.urlencoded({
        extended: true
    })
);

// ==========================================
// HEALTH CHECK
// ==========================================
app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Roadmate API is running 🚚",
        version: "1.1.0"
    });
});

// ==========================================
// HEALTH + DATABASE DIAGNOSTIC
// Open /api/v1/health in a browser to check the deployment.
// ==========================================
app.get("/api/v1/health", async (req, res) => {
    const { pool } = require("./src/config/db");
    const out = { success: true, api: "ok", version: "1.1.0", db: "unknown", paginated_query: "unknown", paginated_execute: "unknown" };
    try {
        await pool.query("SELECT 1");
        out.db = "ok";
    } catch (e) {
        out.db = "failed: " + e.message;
        out.success = false;
    }
    try {
        await pool.query("SELECT id FROM users LIMIT ? OFFSET ?", [1, 0]);
        out.paginated_query = "ok";
    } catch (e) { out.paginated_query = "failed: " + e.message; }
    try {
        await pool.execute("SELECT id FROM users LIMIT ? OFFSET ?", [1, 0]);
        out.paginated_execute = "ok";
    } catch (e) { out.paginated_execute = "failed: " + e.message; }
    res.status(out.success ? 200 : 500).json(out);
});

// ==========================================
// API ROUTES
// ==========================================

const activity = require("./src/middleware/activityMiddleware");
app.use("/api/v1", activity);

// Authentication
app.use("/api/v1/auth", authRoutes);

// Dashboard, reports, masters, config, aliases
app.use("/api/v1", require("./src/routes/extraRoutes"));
app.use("/api/v1/vendors", require("./src/routes/vendorLoadRoutes"));

// Users
app.use("/api/v1/users", userRoutes);

// Companies
app.use("/api/v1/companies", companyRoutes);

// Audit Logs
app.use("/api/v1/audit-logs", auditRoutes);

// Drivers
app.use("/api/v1/drivers", driverRoutes);

// Vehicles
app.use("/api/v1/vehicles", vehicleRoutes);

// Documents
app.use("/api/v1/documents", documentRoutes);

// Freght
app.use("/api/v1/freights", freightRoutes);

// Bilty
app.use("/api/v1/bilties", biltyRoutes);

// Assignment
app.use("/api/v1/assignments", assignmentRoutes);

//trips
app.use("/api/v1/trips", tripRoutes);

// Admin
app.use("/api/v1/admin", adminRoutes);

// Location
app.use("/api/v1/locations", locationRoutes);

// Payment
app.use("/api/v1/payments", paymentRoutes);

// Notification
app.use("/api/v1/notifications", notificationRoutes);

app.use("/api/v1/rides", require("./src/routes/rideRoutes"));
app.use("/api/v1/requirements", require("./src/routes/requirementRoutes"));

// Vendors / broker relationships
app.use("/api/v1/vendors", vendorRoutes);


// ==========================================
// 404 HANDLER
// ==========================================
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API endpoint not found",
        path: req.originalUrl
    });
});

// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================
app.use((err, req, res, next) => {
    console.error("=================================");
    console.error("SERVER ERROR");
    console.error("=================================");
    console.error(err);

    res.status(500).json({
        success: false,
        message: "Internal server error",
        error:
            process.env.NODE_ENV === "development"
                ? err.message
                : undefined
    });
});

// ==========================================
// START SERVER
// ==========================================
const PORT = process.env.PORT || 5000;

app.listen(PORT, async () => {
    console.log("=================================");
    console.log("🚚 ROADmate Backend");
    console.log("=================================");
    console.log(`🚀 Server: http://localhost:${PORT}`);
    console.log(`📡 API: http://localhost:${PORT}/api/v1`);
    console.log(`📄 Documents: http://localhost:${PORT}/api/v1/documents`);
    console.log("=================================");

    await testDatabaseConnection();
    try { await ensureSchema(); } catch (e) { console.warn("ensureSchema failed:", e.message); }
    try { require("./src/utils/scheduler").start(); } catch (e) { console.warn("scheduler not started:", e.message); }
});
