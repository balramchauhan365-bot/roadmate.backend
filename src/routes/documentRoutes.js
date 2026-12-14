
const express = require("express");
const router = express.Router();

const documentController = require("../controllers/documentController");

const {
  authenticateToken,
  authorizeRoles,
} = require("../middleware/authMiddleware");

// All document routes require login
router.use(authenticateToken);

// Create document record
router.post("/", documentController.createDocument);

// Get all documents available to the user
router.get("/", documentController.getDocuments);

// Get document by ID
router.get("/:id", documentController.getDocumentById);

// Verify or reject document (Admin only)
router.patch(
  "/:id/verify",
  authorizeRoles("ADMIN"),
  documentController.verifyDocument
);

// Delete document
router.delete("/:id", documentController.deleteDocument);

module.exports = router;
