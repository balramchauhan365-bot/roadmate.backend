
const express = require("express");
const cors = require("cors");

require("dotenv").config();

const { testDatabaseConnection } = require("./src/config/db");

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
const app = express();

// ==========================================
// MIDDLEWARE
// ==========================================
app.use(cors());
app.use(express.json());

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
        version: "1.0.0"
    });
});

// ==========================================
// API ROUTES
// ==========================================

// Authentication
app.use("/api/v1/auth", authRoutes);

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
});
