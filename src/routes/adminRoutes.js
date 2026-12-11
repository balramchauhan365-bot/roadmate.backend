
const express = require("express");
const router = express.Router();

const {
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
} = require("../controllers/adminController");

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

// All routes in this file require ADMIN access
router.use(authenticateToken, authorizeRoles("ADMIN"));

// Dashboard
router.get("/dashboard", getDashboard);

// Listing APIs
router.get("/users", getAllUsers);
router.get("/companies", getAllCompanies);
router.get("/drivers", getAllDrivers);
router.get("/vehicles", getAllVehicles);
router.get("/freights", getAllFreights);
router.get("/bilties", getAllBilties);
router.get("/assignments", getAllAssignments);

// Verification APIs
router.patch("/companies/:id/verify", verifyCompany);
router.patch("/drivers/:id/verify", verifyDriver);
router.patch("/vehicles/:id/verify", verifyVehicle);

// Audit Logs and Reports
router.get("/audit-logs", getAuditLogs);
router.get("/reports", getReports);

module.exports = router;
