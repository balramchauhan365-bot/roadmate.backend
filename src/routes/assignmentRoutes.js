
const express = require("express");
const router = express.Router();

const assignmentController = require("../controllers/assignmentController");

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

// Authentication
router.use(authenticateToken);

// Allowed roles
router.use(
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER", "DRIVER")
);

// Matching freights
router.get(
    "/matching/freights",
    assignmentController.getAvailableFreights
);

// Matching options
router.get(
    "/matching/:freightId",
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"),
    assignmentController.getMatchingOptions
);

// Create assignment
router.post(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"),
    assignmentController.createAssignment
);

// Driver requests a published freight
router.post(
    "/request",
    authorizeRoles("DRIVER"),
    assignmentController.requestFreight
);

// POST aliases (PRD style): POST /assignments/:id/accept|reject|cancel
for (const [action, status] of [["accept", "ACCEPTED"], ["reject", "REJECTED"], ["cancel", "CANCELLED"]]) {
    router.post(`/:id/${action}`, (req, res, next) => {
        req.body = { ...(req.body || {}), status };
        return assignmentController.updateAssignmentStatus(req, res, next);
    });
}

// Get all assignments
router.get(
    "/",
    assignmentController.getAssignments
);

// Accept assignment
router.patch("/:id/accept", (req, res, next) => {
    req.body = {
        ...(req.body || {}),
        status: "ACCEPTED"
    };

    return assignmentController.updateAssignmentStatus(req, res, next);
});

// Reject assignment
router.patch("/:id/reject", (req, res, next) => {
    req.body = {
        ...(req.body || {}),
        status: "REJECTED"
    };

    return assignmentController.updateAssignmentStatus(req, res, next);
});

// Cancel assignment
router.patch("/:id/cancel", (req, res, next) => {
    req.body = {
        ...(req.body || {}),
        status: "CANCELLED"
    };

    return assignmentController.updateAssignmentStatus(req, res, next);
});

// Update assignment status
router.patch(
    "/:id/status",
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"),
    assignmentController.updateAssignmentStatus
);

// Get assignment by ID
router.get(
    "/:id",
    assignmentController.getAssignmentById
);

module.exports = router;
