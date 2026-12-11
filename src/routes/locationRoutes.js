
const express = require("express");
const router = express.Router();

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const locationController = require("../controllers/locationController");

router.use(authenticateToken);

router.post(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"),
    locationController.createLocation
);

router.get("/", locationController.getLocations);

router.get("/:id", locationController.getLocationById);

router.put(
    "/:id",
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"),
    locationController.updateLocation
);

router.delete(
    "/:id",
    authorizeRoles("ADMIN"),
    locationController.deleteLocation
);

module.exports = router;
