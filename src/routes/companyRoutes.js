const express = require("express");

const router = express.Router();

const {
    createCompany,
    getMyCompany,
    getCompany,
    getAllCompanies,
    updateCompany,
    verifyCompany,
    updateCompanyStatus
} = require("../controllers/companyController");

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");


// ==========================================
// CREATE COMPANY
// TRANSPORTER / BROKER
// ==========================================
router.post(
    "/",
    authenticateToken,
    authorizeRoles("TRANSPORTER", "BROKER"),
    createCompany
);


// ==========================================
// MY COMPANY
// ==========================================
router.get(
    "/my",
    authenticateToken,
    authorizeRoles("TRANSPORTER", "BROKER"),
    getMyCompany
);


// ==========================================
// GET ALL COMPANIES
// ADMIN
// ==========================================
router.get(
    "/",
    authenticateToken,
    authorizeRoles("ADMIN"),
    getAllCompanies
);


// ==========================================
// GET COMPANY
// ==========================================
router.get(
    "/:id",
    authenticateToken,
    getCompany
);


// ==========================================
// UPDATE COMPANY
// OWNER / ADMIN
// ==========================================
router.put(
    "/:id",
    authenticateToken,
    authorizeRoles("TRANSPORTER", "BROKER", "ADMIN"),
    updateCompany
);


// ==========================================
// VERIFY COMPANY
// ADMIN
// ==========================================
router.patch(
    "/:id/verify",
    authenticateToken,
    authorizeRoles("ADMIN"),
    verifyCompany
);


// ==========================================
// COMPANY STATUS
// ADMIN
// ==========================================
router.patch(
    "/:id/status",
    authenticateToken,
    authorizeRoles("ADMIN"),
    updateCompanyStatus
);


module.exports = router;