
const express = require("express");
const router = express.Router();

const notificationController = require("../controllers/notificationController");
const { authenticateToken } = require("../middleware/authMiddleware");

router.use(authenticateToken);

// GET ALL NOTIFICATIONS
router.get("/", notificationController.getNotifications);

// MARK SINGLE NOTIFICATION AS READ
router.patch("/:id/read", notificationController.markAsRead);

// MARK ALL NOTIFICATIONS AS READ
router.patch("/read-all", notificationController.markAllAsRead);

// DELETE NOTIFICATION
router.delete("/:id", notificationController.deleteNotification);

module.exports = router;
