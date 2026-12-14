
const crypto = require("crypto");
const { pool } = require("../config/db");
const notificationModel = require("../models/notificationModel");

// ==========================================
// AUTH HELPERS
// ==========================================
const getUserId = (req) =>
  req.user?.id ||
  req.user?.userId ||
  req.user?.user_id ||
  req.user?.sub ||
  null;

const isAdmin = (req) => req.user?.role === "ADMIN";

// ==========================================
// SAFE NOTIFICATION HELPER
// Notification failure must not break document APIs
// ==========================================
async function sendNotificationSafely(notificationData) {
  try {
    await notificationModel.createNotification(notificationData);
  } catch (error) {
    console.error("Document notification error:", error.message);
  }
}

// ==========================================
// NOTIFY ALL ACTIVE ADMINS
// ==========================================
async function notifyAdminsAboutDocument(document) {
  try {
    const [admins] = await pool.execute(
      `SELECT id
       FROM users
       WHERE role = 'ADMIN'
         AND is_active = 1`
    );

    for (const admin of admins) {
      await sendNotificationSafely({
        recipient_user_id: admin.id,
        notification_type: "DOCUMENT_UPLOADED",
        title: "New Document Uploaded",
        message: `A new ${document.document_type} document has been uploaded and requires verification.`,
        reference_type: document.entity_type,
        reference_id: document.entity_id
      });
    }
  } catch (error) {
    console.error("Admin document notification error:", error.message);
  }
}

// ==========================================
// CREATE DOCUMENT
// ==========================================
exports.createDocument = async (req, res) => {
  try {
    const uploadedBy = getUserId(req);

    if (!uploadedBy) {
      return res.status(401).json({
        success: false,
        message: "User ID not found in authentication token"
      });
    }

    const {
      document_type,
      entity_type,
      entity_id,
      file_name,
      file_url,
      file_type,
      file_size,
      document_number,
      issue_date,
      expiry_date
    } = req.body;

    const allowedEntities = [
      "USER",
      "COMPANY",
      "DRIVER",
      "VEHICLE",
      "FREIGHT",
      "BILTY",
      "TRIP"
    ];

    if (
      !document_type ||
      !entity_type ||
      !entity_id ||
      !file_name ||
      !file_url
    ) {
      return res.status(400).json({
        success: false,
        message:
          "document_type, entity_type, entity_id, file_name and file_url are required"
      });
    }

    if (!allowedEntities.includes(entity_type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid entity_type"
      });
    }

    if (
      file_size != null &&
      (
        !Number.isSafeInteger(Number(file_size)) ||
        Number(file_size) < 0
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "file_size must be a valid non-negative integer"
      });
    }

    const id = crypto.randomUUID();

    await pool.execute(
      `INSERT INTO documents (
        id,
        document_type,
        entity_type,
        entity_id,
        file_name,
        file_url,
        file_type,
        file_size,
        document_number,
        issue_date,
        expiry_date,
        verification_status,
        uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
      [
        id,
        document_type,
        entity_type,
        entity_id,
        file_name,
        file_url,
        file_type || null,
        file_size == null ? null : Number(file_size),
        document_number || null,
        issue_date || null,
        expiry_date || null,
        uploadedBy
      ]
    );

    const [rows] = await pool.execute(
      "SELECT * FROM documents WHERE id = ?",
      [id]
    );

    // Notify active admins about new document
    await notifyAdminsAboutDocument(rows[0]);

    return res.status(201).json({
      success: true,
      message: "Document record created successfully",
      data: rows[0]
    });

  } catch (error) {
    console.error("Create document error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create document"
    });
  }
};

// ==========================================
// GET ALL DOCUMENTS
// Admin: all documents
// Other users: their uploaded documents
// ==========================================
exports.getDocuments = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const [rows] = isAdmin(req)
      ? await pool.execute(
          "SELECT * FROM documents ORDER BY created_at DESC"
        )
      : await pool.execute(
          `SELECT * FROM documents
           WHERE uploaded_by = ?
           ORDER BY created_at DESC`,
          [userId]
        );

    return res.json({
      success: true,
      count: rows.length,
      data: rows
    });

  } catch (error) {
    console.error("Get documents error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch documents"
    });
  }
};

// ==========================================
// GET DOCUMENT BY ID
// ==========================================
exports.getDocumentById = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const [rows] = await pool.execute(
      "SELECT * FROM documents WHERE id = ?",
      [req.params.id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Document not found"
      });
    }

    const document = rows[0];

    if (!isAdmin(req) && document.uploaded_by !== userId) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this document"
      });
    }

    return res.json({
      success: true,
      data: document
    });

  } catch (error) {
    console.error("Get document error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch document"
    });
  }
};

// ==========================================
// ADMIN VERIFY OR REJECT DOCUMENT
// ==========================================
exports.verifyDocument = async (req, res) => {
  try {
    // Explicit ADMIN permission check
    if (!isAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: "Only ADMIN can verify or reject documents"
      });
    }

    const { verification_status } = req.body;

    if (!["VERIFIED", "REJECTED"].includes(verification_status)) {
      return res.status(400).json({
        success: false,
        message: "verification_status must be VERIFIED or REJECTED"
      });
    }

    // Get document before updating
    const [existingRows] = await pool.execute(
      "SELECT * FROM documents WHERE id = ?",
      [req.params.id]
    );

    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: "Document not found"
      });
    }

    const document = existingRows[0];

    await pool.execute(
      `UPDATE documents
       SET verification_status = ?
       WHERE id = ?`,
      [verification_status, req.params.id]
    );

    const [rows] = await pool.execute(
      "SELECT * FROM documents WHERE id = ?",
      [req.params.id]
    );

    // Notify the user who uploaded the document
    await sendNotificationSafely({
      recipient_user_id: document.uploaded_by,
      notification_type: `DOCUMENT_${verification_status}`,
      title:
        verification_status === "VERIFIED"
          ? "Document Verified"
          : "Document Rejected",
      message:
        verification_status === "VERIFIED"
          ? `Your ${document.document_type} document has been verified successfully.`
          : `Your ${document.document_type} document has been rejected. Please review and upload the correct document.`,
      reference_type: document.entity_type,
      reference_id: document.entity_id
    });

    return res.json({
      success: true,
      message: `Document ${verification_status.toLowerCase()} successfully`,
      data: rows[0]
    });

  } catch (error) {
    console.error("Verify document error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to verify document"
    });
  }
};

// ==========================================
// DELETE DOCUMENT
// Admin or uploader, only while PENDING
// ==========================================
exports.deleteDocument = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const [rows] = await pool.execute(
      "SELECT * FROM documents WHERE id = ?",
      [req.params.id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Document not found"
      });
    }

    const document = rows[0];

    if (!isAdmin(req) && document.uploaded_by !== userId) {
      return res.status(403).json({
        success: false,
        message: "You cannot delete this document"
      });
    }

    if (
      !isAdmin(req) &&
      document.verification_status !== "PENDING"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only pending documents can be deleted by uploader"
      });
    }

    await pool.execute(
      "DELETE FROM documents WHERE id = ?",
      [req.params.id]
    );

    return res.json({
      success: true,
      message: "Document record deleted successfully"
    });

  } catch (error) {
    console.error("Delete document error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete document"
    });
  }
};
