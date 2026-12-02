const express = require("express");

const router = express.Router();

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const {
    createDriver,
    getAllDrivers,
    getDriverById,
    getMyDriverProfile,
    updateDriver,
    updateAvailability,
    verifyDriver,
    updateActiveStatus,
    deleteDriver,
    lookupDriverUser
} = require("../controllers/driverController");


// =====================================================
// AUTHENTICATION
// =====================================================

router.use(authenticateToken);

// Find a registered driver account by mobile (ADMIN + TRANSPORTER)
router.get(
    "/lookup",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    lookupDriverUser
);


// =====================================================
// GET ALL DRIVERS
// ADMIN + TRANSPORTER
// DRIVER -> only own profile through controller
// =====================================================

router.get(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    getAllDrivers
);


// =====================================================
// GET MY DRIVER PROFILE
// DRIVER ONLY
// =====================================================

router.get(
    "/me",
    authorizeRoles("DRIVER"),
    getMyDriverProfile
);


// =====================================================
// CREATE DRIVER
// ADMIN + TRANSPORTER
// =====================================================

router.post(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    createDriver
);


// =====================================================
// GET DRIVER BY ID
// ADMIN + TRANSPORTER + DRIVER
// Controller handles ownership
// =====================================================

router.get(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    getDriverById
);


// =====================================================
// UPDATE DRIVER
// ADMIN + TRANSPORTER + DRIVER
// Controller handles ownership
// =====================================================

router.put(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    updateDriver
);


// =====================================================
// UPDATE DRIVER AVAILABILITY
// ADMIN + TRANSPORTER + DRIVER
// Controller handles ownership
// =====================================================

router.patch(
    "/:id/availability",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    updateAvailability
);


// =====================================================
// VERIFY DRIVER
// ADMIN ONLY
// =====================================================

router.patch(
    "/:id/verification",
    authorizeRoles("ADMIN"),
    verifyDriver
);


// =====================================================
// UPDATE ACTIVE STATUS
// ADMIN + TRANSPORTER
// =====================================================

router.patch(
    "/:id/status",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    updateActiveStatus
);


// =====================================================
// DELETE DRIVER
// ADMIN + TRANSPORTER
// =====================================================

router.delete(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    deleteDriver
);


module.exports = router;