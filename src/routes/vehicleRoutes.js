const express = require("express");

const router = express.Router();

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const {
    createVehicle,
    getAllVehicles,
    getVehicleById,
    updateVehicle,
    verifyVehicle,
    updateStatus,
    updateActiveStatus,
    deleteVehicle
} = require("../controllers/vehicleController");


/**
 * All vehicle routes require authentication
 */
router.use(authenticateToken);


/**
 * CREATE VEHICLE
 * ADMIN / TRANSPORTER
 */
router.post(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    createVehicle
);


/**
 * GET ALL VEHICLES
 * ADMIN / TRANSPORTER / DRIVER
 */
router.get(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    getAllVehicles
);


/**
 * GET VEHICLE
 */
router.get(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    getVehicleById
);


/**
 * UPDATE VEHICLE
 */
router.put(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER", "DRIVER"),
    updateVehicle
);


/**
 * VERIFY VEHICLE
 * ADMIN ONLY
 */
router.patch(
    "/:id/verify",
    authorizeRoles("ADMIN"),
    verifyVehicle
);


/**
 * UPDATE VEHICLE STATUS
 * ADMIN / TRANSPORTER
 */
router.patch(
    "/:id/status",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    updateStatus
);


/**
 * UPDATE ACTIVE STATUS
 * ADMIN / TRANSPORTER
 */
router.patch(
    "/:id/active",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    updateActiveStatus
);


/**
 * DELETE VEHICLE
 */
router.delete(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER"),
    deleteVehicle
);


module.exports = router;