
const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const tripController = require("../controllers/tripController");
const { authenticateToken } = require("../middleware/authMiddleware");

router.use(authenticateToken);

// POD storage directory
const podDirectory = path.join(__dirname, "../../uploads/pod");

if (!fs.existsSync(podDirectory)) {
    fs.mkdirSync(podDirectory, { recursive: true });
}

// POD file storage
const podStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, podDirectory);
    },

    filename: (req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();
        cb(null, `${crypto.randomUUID()}${extension}`);
    }
});

// Allow only PDF, JPG and PNG
const podUpload = multer({
    storage: podStorage,
    limits: {
        fileSize: 10 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            "application/pdf",
            "image/jpeg",
            "image/png"
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return cb(
                new Error("Only PDF, JPG and PNG files are allowed")
            );
        }

        cb(null, true);
    }
});

// Handle Multer errors
const handlePodUpload = (req, res, next) => {
    podUpload.single("pod")(req, res, (error) => {
        if (error) {
            return res.status(400).json({
                success: false,
                message: error.message || "POD upload failed"
            });
        }

        next();
    });
};

// ==========================================
// CREATE TRIP
// ==========================================
router.post("/", tripController.createTrip);

// ==========================================
// GET ALL TRIPS
// ==========================================
router.get("/", tripController.getAllTrips);

// ==========================================
// POD ROUTES
// ==========================================

// Upload POD
router.post(
    "/:id/pod",
    handlePodUpload,
    tripController.uploadTripPod
);

// Get POD list
router.get(
    "/:id/pod",
    tripController.getTripPod
);

// Securely open/download POD file
router.get(
    "/:id/pod/:documentId/file",
    tripController.getTripPodFile
);

// ==========================================
// TRIP STATUS ROUTES
// ==========================================

router.patch("/:id/pickup-start", (req, res, next) => {
    req.body = { ...(req.body || {}), status: "PICKUP_STARTED" };
    return tripController.updateTripStatus(req, res, next);
});

router.patch("/:id/picked-up", (req, res, next) => {
    req.body = { ...(req.body || {}), status: "PICKED_UP" };
    return tripController.updateTripStatus(req, res, next);
});

router.patch("/:id/in-transit", (req, res, next) => {
    req.body = { ...(req.body || {}), status: "IN_TRANSIT" };
    return tripController.updateTripStatus(req, res, next);
});

router.patch("/:id/delivered", (req, res, next) => {
    req.body = { ...(req.body || {}), status: "DELIVERED" };
    return tripController.updateTripStatus(req, res, next);
});

router.patch("/:id/close", (req, res, next) => {
    req.body = { ...(req.body || {}), status: "CLOSED" };
    return tripController.updateTripStatus(req, res, next);
});

router.patch("/:id/cancel", (req, res, next) => {
    req.body = { ...(req.body || {}), status: "CANCELLED" };
    return tripController.updateTripStatus(req, res, next);
});

// Generic status update
router.patch("/:id/status", tripController.updateTripStatus);

// Update notes
router.patch("/:id/notes", tripController.updateTripNotes);

// Get Trip by ID (keep last)
router.get("/:id", tripController.getTripById);

module.exports = router;
