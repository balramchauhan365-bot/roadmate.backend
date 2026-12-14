
const { pool } = require("../config/db");
const tripModel = require("../models/tripModel");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Resolve the same uploads folder used by tripRoutes.js
const POD_DIRECTORIES = [
  path.resolve(__dirname, "../../uploads/pod"),
  path.resolve(process.cwd(), "uploads/pod")
];

const POD_DIRECTORY = POD_DIRECTORIES[0];

const getUserId = (user) =>
  user?.id || user?.userId || user?.user_id;

// Find the actual stored POD file
const findPodFile = (storedFileName) => {
  const safeFileName = path.basename(storedFileName || "");

  if (!safeFileName) return null;

  for (const directory of POD_DIRECTORIES) {
    const fullPath = path.join(directory, safeFileName);

    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }

  return null;
};

// Check whether the logged-in user owns the freight or its company
const checkFreightAccess = async (user, freightId) => {
  if (user.role === "ADMIN") return true;

  const [rows] = await pool.execute(
    `SELECT f.created_by_user_id, c.owner_user_id
     FROM freights f
     LEFT JOIN companies c ON c.id = f.company_id
     WHERE f.id = ?
     LIMIT 1`,
    [freightId]
  );

  if (!rows.length) return false;

  const userId = getUserId(user);

  return (
    rows[0].created_by_user_id === userId ||
    rows[0].owner_user_id === userId
  );
};

// Get logged-in driver's driver profile ID
const getDriverProfile = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT id FROM drivers WHERE user_id = ? LIMIT 1`,
    [userId]
  );

  return rows[0] || null;
};

// Check whether user can access a trip
const checkTripAccess = async (user, trip) => {
  if (user.role === "ADMIN") return true;

  const userId = getUserId(user);

  if (user.role === "DRIVER") {
    const driver = await getDriverProfile(userId);
    return !!driver && driver.id === trip.driver_id;
  }

  if (["TRANSPORTER", "BROKER"].includes(user.role)) {
    return checkFreightAccess(user, trip.freight_id);
  }

  return false;
};

const removeUploadedFile = (filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

// CREATE TRIP
const createTrip = async (req, res) => {
  try {
    const { assignment_id } = req.body;

    if (!assignment_id) {
      return res.status(400).json({
        success: false,
        message: "assignment_id is required"
      });
    }

    if (!["ADMIN", "TRANSPORTER", "BROKER"].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Only transporter, broker or admin can create a trip"
      });
    }

    const [rows] = await pool.execute(
      `SELECT
         a.id,
         a.status,
         a.freight_id,
         f.created_by_user_id,
         c.owner_user_id
       FROM assignments a
       JOIN freights f ON f.id = a.freight_id
       LEFT JOIN companies c ON c.id = f.company_id
       WHERE a.id = ?
       LIMIT 1`,
      [assignment_id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found"
      });
    }

    const assignment = rows[0];
    const userId = getUserId(req.user);

    if (
      req.user.role !== "ADMIN" &&
      assignment.created_by_user_id !== userId &&
      assignment.owner_user_id !== userId
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to create a trip for this freight"
      });
    }

    const trip = await tripModel.createTrip(assignment_id);

    return res.status(201).json({
      success: true,
      message: "Trip created successfully",
      data: trip
    });
  } catch (error) {
    console.error("Create Trip Error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Trip creation failed"
    });
  }
};

// GET ALL TRIPS
const getAllTrips = async (req, res) => {
  try {
    const {
      status,
      freight_id,
      driver_id,
      vehicle_id,
      assignment_id
    } = req.query;

    if (status && !tripModel.validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid trip status"
      });
    }

    let sql = `
      SELECT
        t.*,
        f.freight_id AS freight_number,
        d.license_number,
        du.first_name AS driver_first_name,
        du.last_name AS driver_last_name,
        du.mobile AS driver_mobile,
        f.goods_type,
        sl.city AS source_city,
        dl.city AS destination_city,
        v.vehicle_number,
        v.vehicle_type
      FROM trips t
      JOIN freights f ON f.id = t.freight_id
      LEFT JOIN companies c ON c.id = f.company_id
      LEFT JOIN drivers d ON d.id = t.driver_id
      LEFT JOIN users du ON du.id = d.user_id
      LEFT JOIN locations sl ON sl.id = f.source_location_id
      LEFT JOIN locations dl ON dl.id = f.destination_location_id
      LEFT JOIN vehicles v ON v.id = t.vehicle_id
      WHERE 1 = 1
    `;

    const params = [];
    const userId = getUserId(req.user);

    if (req.user.role === "DRIVER") {
      const driver = await getDriverProfile(userId);

      if (!driver) {
        return res.status(404).json({
          success: false,
          message: "Your transporter has not added you as a driver yet. Give them your registered mobile number so they can add you from Drivers > Add driver."
        });
      }

      sql += " AND t.driver_id = ?";
      params.push(driver.id);
    } else if (req.user.role === "ADMIN") {
      // Admin can see all trips
    } else if (["TRANSPORTER", "BROKER"].includes(req.user.role)) {
      sql += " AND (f.created_by_user_id = ? OR c.owner_user_id = ?)";
      params.push(userId, userId);
    } else {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view trips"
      });
    }

    if (status) {
      sql += " AND t.status = ?";
      params.push(status);
    }

    if (freight_id) {
      sql += " AND t.freight_id = ?";
      params.push(freight_id);
    }

    if (driver_id && req.user.role === "ADMIN") {
      sql += " AND t.driver_id = ?";
      params.push(driver_id);
    }

    if (vehicle_id) {
      sql += " AND t.vehicle_id = ?";
      params.push(vehicle_id);
    }

    if (assignment_id) {
      sql += " AND t.assignment_id = ?";
      params.push(assignment_id);
    }

    sql += " ORDER BY t.created_at DESC";

    const [trips] = await pool.execute(sql, params);

    return res.status(200).json({
      success: true,
      count: trips.length,
      data: trips
    });
  } catch (error) {
    console.error("Get All Trips Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch trips",
      error: error.message
    });
  }
};

// GET TRIP BY ID
const getTripById = async (req, res) => {
  try {
    const { id } = req.params;

    const trip = await tripModel.getTripById(id);

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: "Trip not found"
      });
    }

    const allowed = await checkTripAccess(req.user, trip);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this trip"
      });
    }

    return res.status(200).json({
      success: true,
      data: trip
    });
  } catch (error) {
    console.error("Get Trip Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch trip",
      error: error.message
    });
  }
};

// UPDATE TRIP STATUS
const updateTripStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, notes } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: "status is required"
      });
    }

    if (!tripModel.validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid trip status"
      });
    }

    const trip = await tripModel.getTripById(id);

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: "Trip not found"
      });
    }

    const role = req.user.role;
    const userId = getUserId(req.user);

    if (role === "DRIVER") {
      const driver = await getDriverProfile(userId);

      if (!driver || driver.id !== trip.driver_id) {
        return res.status(403).json({
          success: false,
          message: "You can only update your own trips"
        });
      }

      const driverAllowedStatuses = [
        "PICKUP_STARTED",
        "PICKED_UP",
        "IN_TRANSIT",
        "DELIVERED"
      ];

      if (!driverAllowedStatuses.includes(status)) {
        return res.status(403).json({
          success: false,
          message: "Driver is not allowed to set this trip status"
        });
      }
    } else if (["TRANSPORTER", "BROKER"].includes(role)) {
      const allowed = await checkTripAccess(req.user, trip);

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to update this trip"
        });
      }

      if (!["CLOSED", "CANCELLED"].includes(status)) {
        return res.status(403).json({
          success: false,
          message: "Transporter or broker can only close or cancel the trip"
        });
      }
    } else if (role !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update trip status"
      });
    }

    const updatedTrip = await tripModel.updateTripStatus(
      id,
      status,
      notes === undefined ? null : notes
    );

    return res.status(200).json({
      success: true,
      message: `Trip status updated to ${status}`,
      data: updatedTrip
    });
  } catch (error) {
    console.error("Update Trip Status Error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Trip status update failed"
    });
  }
};

// UPDATE TRIP NOTES
const updateTripNotes = async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    if (notes === undefined) {
      return res.status(400).json({
        success: false,
        message: "notes is required"
      });
    }

    const trip = await tripModel.getTripById(id);

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: "Trip not found"
      });
    }

    const allowed = await checkTripAccess(req.user, trip);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update these trip notes"
      });
    }

    const updatedTrip = await tripModel.updateTripNotes(id, notes);

    return res.status(200).json({
      success: true,
      message: "Trip notes updated successfully",
      data: updatedTrip
    });
  } catch (error) {
    console.error("Update Trip Notes Error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Failed to update trip notes"
    });
  }
};

// UPLOAD TRIP POD
const uploadTripPod = async (req, res) => {
  const uploadedPath = req.file?.path;

  try {
    const { id } = req.params;
    const userId = getUserId(req.user);

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "POD file is required. Use form-data key: pod"
      });
    }

    if (!userId) {
      removeUploadedFile(uploadedPath);

      return res.status(401).json({
        success: false,
        message: "User ID not found in authentication token"
      });
    }

    const trip = await tripModel.getTripById(id);

    if (!trip) {
      removeUploadedFile(uploadedPath);

      return res.status(404).json({
        success: false,
        message: "Trip not found"
      });
    }

    const allowed = await checkTripAccess(req.user, trip);

    if (!allowed) {
      removeUploadedFile(uploadedPath);

      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this trip"
      });
    }

    if (!["DRIVER", "ADMIN"].includes(req.user.role)) {
      removeUploadedFile(uploadedPath);

      return res.status(403).json({
        success: false,
        message: "Only assigned driver or admin can upload POD"
      });
    }

    if (!["DELIVERED", "CLOSED"].includes(trip.status)) {
      removeUploadedFile(uploadedPath);

      return res.status(400).json({
        success: false,
        message: "POD can only be uploaded after trip delivery"
      });
    }

    const [existing] = await pool.execute(
      `SELECT id FROM documents
       WHERE entity_type = 'TRIP'
       AND entity_id = ?
       AND document_type = 'POD'
       LIMIT 1`,
      [id]
    );

    if (existing.length) {
      removeUploadedFile(uploadedPath);

      return res.status(409).json({
        success: false,
        message: "POD already exists for this trip"
      });
    }

    const documentId = crypto.randomUUID();

    // Save the real Multer filename in the database.
    const storedFileName = req.file.filename;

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
        verification_status,
        uploaded_by
      ) VALUES (?, 'POD', 'TRIP', ?, ?, ?, ?, ?, 'PENDING', ?)`,
      [
        documentId,
        id,
        req.file.originalname,
        storedFileName,
        req.file.mimetype,
        req.file.size,
        userId
      ]
    );

    const [documents] = await pool.execute(
      "SELECT * FROM documents WHERE id = ?",
      [documentId]
    );

    const document = {
      ...documents[0],
      file_url: `/api/v1/trips/${id}/pod/${documentId}/file`
    };

    return res.status(201).json({
      success: true,
      message: "Trip POD uploaded successfully",
      data: document
    });

  } catch (error) {
    removeUploadedFile(uploadedPath);

    console.error("Upload Trip POD Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to upload Trip POD",
      error: process.env.NODE_ENV === "development"
        ? error.message
        : undefined
    });
  }
};

// GET TRIP POD LIST
const getTripPod = async (req, res) => {
  try {
    const { id } = req.params;

    const trip = await tripModel.getTripById(id);

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: "Trip not found"
      });
    }

    const allowed = await checkTripAccess(req.user, trip);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this trip POD"
      });
    }

    const [documents] = await pool.execute(
      `SELECT
         id,
         document_type,
         entity_type,
         entity_id,
         file_name,
         file_type,
         file_size,
         verification_status,
         uploaded_by,
         created_at
       FROM documents
       WHERE entity_type = 'TRIP'
       AND entity_id = ?
       AND document_type = 'POD'
       ORDER BY created_at DESC`,
      [id]
    );

    const data = documents.map((document) => ({
      ...document,
      file_url: `/api/v1/trips/${id}/pod/${document.id}/file`
    }));

    return res.status(200).json({
      success: true,
      count: data.length,
      data
    });

  } catch (error) {
    console.error("Get Trip POD Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch Trip POD"
    });
  }
};

// GET / SECURE POD FILE ACCESS
const getTripPodFile = async (req, res) => {
  try {
    const { id, documentId } = req.params;

    const trip = await tripModel.getTripById(id);

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: "Trip not found"
      });
    }

    const allowed = await checkTripAccess(req.user, trip);

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this POD"
      });
    }

    const [rows] = await pool.execute(
      `SELECT id, file_url, file_name, file_type
       FROM documents
       WHERE id = ?
       AND entity_type = 'TRIP'
       AND entity_id = ?
       AND document_type = 'POD'
       LIMIT 1`,
      [documentId, id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "POD document not found"
      });
    }

    // file_url stores the physical Multer filename.
    const absolutePath = findPodFile(rows[0].file_url);

    if (!absolutePath) {
      console.error("POD file not found:", {
        storedFileName: rows[0].file_url,
        searchedDirectories: POD_DIRECTORIES
      });

      return res.status(404).json({
        success: false,
        message: "POD file is missing from server storage"
      });
    }

    res.setHeader(
      "Content-Type",
      rows[0].file_type || "application/octet-stream"
    );

    res.setHeader(
      "Content-Disposition",
      `inline; filename="${path.basename(rows[0].file_name)}"`
    );

    return res.sendFile(absolutePath);

  } catch (error) {
    console.error("Get POD File Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve POD file"
    });
  }
};

module.exports = {
  createTrip,
  getAllTrips,
  getTripById,
  updateTripStatus,
  updateTripNotes,
  uploadTripPod,
  getTripPod,
  getTripPodFile
};
