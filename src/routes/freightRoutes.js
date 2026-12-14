
const express = require("express");
const router = express.Router();

const freightController = require("../controllers/freightController");

const {
  authenticateToken,
  authorizeRoles
} = require("../middleware/authMiddleware");

// All freight routes require login
router.use(authenticateToken);

// Allowed roles
router.use(
  authorizeRoles("ADMIN", "TRANSPORTER", "BROKER")
);

// Create freight
router.post("/", freightController.createFreight);

// Get all freights
router.get("/", freightController.getFreights);

// Get freight by ID
router.get("/:id", freightController.getFreightById);

// Update freight
router.put("/:id", freightController.updateFreight);

// Update freight status
router.patch("/:id/status", freightController.updateFreightStatus);

// Publish freight
router.patch("/:id/publish", freightController.publishFreight);

// Cancel freight
router.patch("/:id/cancel", freightController.cancelFreight);

// Delete freight
router.delete("/:id", freightController.deleteFreight);

module.exports = router;
