
const crypto = require("crypto");
const { pool } = require("../config/db");

// ==========================================
// COMMON HELPERS
// ==========================================

const getUserId = (req) =>
  req.user?.id || req.user?.userId || req.user?.user_id;

const isAdmin = (req) =>
  String(req.user?.role || "").toUpperCase() === "ADMIN";

const allowedVehicleTypes = [
  "TRUCK",
  "TRAILER",
  "DUMPER",
  "TANKER",
  "CONTAINER",
  "OTHER"
];

const allowedStatuses = [
  "DRAFT",
  "PUBLISHED",
  "OFFERED",
  "ACCEPTED",
  "ASSIGNED",
  "PICKUP_STARTED",
  "PICKED_UP",
  "IN_TRANSIT",
  "DELIVERED",
  "CLOSED",
  "CANCELLED",
  "EXPIRED",
  "REJECTED"
];

const generateFreightId = () => {
  return (
    "FRG-" +
    Date.now() +
    "-" +
    crypto.randomBytes(3).toString("hex").toUpperCase()
  );
};

const isValidDate = (value) => {
  if (!value) return true;
  return !Number.isNaN(new Date(value).getTime());
};

const isValidNumber = (value) => {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (
      Number.isFinite(Number(value)) &&
      Number(value) >= 0
    )
  );
};

const checkFreightOwnership = (freight, userId, req) => {
  return (
    isAdmin(req) ||
    String(freight.created_by_user_id) === String(userId)
  );
};


// ==========================================
// CREATE FREIGHT
// POST /api/v1/freights
// ==========================================

exports.createFreight = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "User authentication required"
      });
    }

    const {
      company_id,
      source_location_id,
      destination_location_id,
      pickup_start,
      pickup_end,
      vehicle_type,
      required_capacity,
      capacity_unit,
      goods_type,
      packages,
      rate,
      fare,
      source_radius_km,
      destination_radius_km,
      description
    } = req.body;

    // Required fields
    if (
      !company_id ||
      !source_location_id ||
      !destination_location_id ||
      !vehicle_type ||
      !goods_type
    ) {
      return res.status(400).json({
        success: false,
        message:
          "company_id, source_location_id, destination_location_id, vehicle_type and goods_type are required"
      });
    }

    const vehicleType = String(vehicle_type).toUpperCase();

    if (!allowedVehicleTypes.includes(vehicleType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid vehicle_type",
        allowed_vehicle_types: allowedVehicleTypes
      });
    }

    if (source_location_id === destination_location_id) {
      return res.status(400).json({
        success: false,
        message: "Source and destination locations must be different"
      });
    }

    // Check company
    const [companies] = await pool.execute(
      "SELECT id, owner_user_id FROM companies WHERE id = ?",
      [company_id]
    );

    if (!companies.length) {
      return res.status(404).json({
        success: false,
        message: "Company not found"
      });
    }

    if (
      !isAdmin(req) &&
      String(companies[0].owner_user_id) !== String(userId)
    ) {
      return res.status(403).json({
        success: false,
        message: "You cannot create freight for this company"
      });
    }

    // Check source location
    const [source] = await pool.execute(
      "SELECT id FROM locations WHERE id = ?",
      [source_location_id]
    );

    if (!source.length) {
      return res.status(404).json({
        success: false,
        message: "Source location not found"
      });
    }

    // Check destination location
    const [destination] = await pool.execute(
      "SELECT id FROM locations WHERE id = ?",
      [destination_location_id]
    );

    if (!destination.length) {
      return res.status(404).json({
        success: false,
        message: "Destination location not found"
      });
    }

    // Validate numeric fields
    const numericFields = {
      required_capacity,
      packages,
      rate,
      fare,
      source_radius_km,
      destination_radius_km
    };

    for (const [key, value] of Object.entries(numericFields)) {
      if (!isValidNumber(value)) {
        return res.status(400).json({
          success: false,
          message: `${key} must be a valid non-negative number`
        });
      }
    }

    if (
      packages !== undefined &&
      packages !== null &&
      packages !== "" &&
      !Number.isInteger(Number(packages))
    ) {
      return res.status(400).json({
        success: false,
        message: "packages must be an integer"
      });
    }

    // Validate pickup dates
    if (!isValidDate(pickup_start) || !isValidDate(pickup_end)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pickup date"
      });
    }

    if (
      pickup_start &&
      pickup_end &&
      new Date(pickup_end) < new Date(pickup_start)
    ) {
      return res.status(400).json({
        success: false,
        message: "pickup_end cannot be before pickup_start"
      });
    }

    const id = crypto.randomUUID();
    const freightId = generateFreightId();

    await pool.execute(
      `INSERT INTO freights (
        id,
        freight_id,
        created_by_user_id,
        company_id,
        source_location_id,
        destination_location_id,
        pickup_start,
        pickup_end,
        vehicle_type,
        required_capacity,
        capacity_unit,
        goods_type,
        packages,
        rate,
        fare,
        source_radius_km,
        destination_radius_km,
        status,
        description
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?
      )`,
      [
        id,
        freightId,
        userId,
        company_id,
        source_location_id,
        destination_location_id,
        pickup_start || null,
        pickup_end || null,
        vehicleType,
        required_capacity ?? null,
        capacity_unit || "KG",
        String(goods_type).trim(),
        packages ?? null,
        rate ?? null,
        fare ?? null,
        source_radius_km ?? null,
        destination_radius_km ?? null,
        description || null
      ]
    );

    const [rows] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    return res.status(201).json({
      success: true,
      message: "Freight created successfully",
      data: rows[0]
    });

  } catch (error) {
    console.error("Create freight error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create freight",
      error: error.message
    });
  }
};


// ==========================================
// GET ALL FREIGHTS
// GET /api/v1/freights
// ==========================================

exports.getFreights = async (req, res) => {
  try {
    const userId = getUserId(req);

    let sql = `
      SELECT
        f.*,
        sl.city AS source_city,
        sl.state AS source_state,
        dl.city AS destination_city,
        dl.state AS destination_state
      FROM freights f
      LEFT JOIN locations sl
        ON f.source_location_id = sl.id
      LEFT JOIN locations dl
        ON f.destination_location_id = dl.id
    `;

    const conditions = [];
    const params = [];

    if (!isAdmin(req)) {
      conditions.push("f.created_by_user_id = ?");
      params.push(userId);
    }

    if (req.query.status) {
      const status = String(req.query.status).toUpperCase();

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid freight status",
          allowed_statuses: allowedStatuses
        });
      }

      conditions.push("f.status = ?");
      params.push(status);
    }

    if (req.query.vehicle_type) {
      const vehicleType = String(req.query.vehicle_type).toUpperCase();

      if (!allowedVehicleTypes.includes(vehicleType)) {
        return res.status(400).json({
          success: false,
          message: "Invalid vehicle_type",
          allowed_vehicle_types: allowedVehicleTypes
        });
      }

      conditions.push("f.vehicle_type = ?");
      params.push(vehicleType);
    }

    if (conditions.length) {
      sql += " WHERE " + conditions.join(" AND ");
    }

    sql += " ORDER BY f.created_at DESC";

    const [rows] = await pool.execute(sql, params);

    return res.json({
      success: true,
      count: rows.length,
      data: rows
    });

  } catch (error) {
    console.error("Get freights error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch freights"
    });
  }
};


// ==========================================
// GET FREIGHT BY ID
// GET /api/v1/freights/:id
// ==========================================

exports.getFreightById = async (req, res) => {
  try {
    const userId = getUserId(req);

    const [rows] = await pool.execute(
      `SELECT
        f.*,
        sl.city AS source_city,
        sl.state AS source_state,
        dl.city AS destination_city,
        dl.state AS destination_state
       FROM freights f
       LEFT JOIN locations sl
         ON f.source_location_id = sl.id
       LEFT JOIN locations dl
         ON f.destination_location_id = dl.id
       WHERE f.id = ?`,
      [req.params.id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Freight not found"
      });
    }

    const freight = rows[0];

    if (!checkFreightOwnership(freight, userId, req)) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this freight"
      });
    }

    return res.json({
      success: true,
      data: freight
    });

  } catch (error) {
    console.error("Get freight error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch freight"
    });
  }
};


// ==========================================
// UPDATE FREIGHT
// PUT /api/v1/freights/:id
// Only DRAFT freight can be updated
// ==========================================

exports.updateFreight = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;

    const [rows] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Freight not found"
      });
    }

    const freight = rows[0];

    if (!checkFreightOwnership(freight, userId, req)) {
      return res.status(403).json({
        success: false,
        message: "You cannot update this freight"
      });
    }

    if (freight.status !== "DRAFT") {
      return res.status(400).json({
        success: false,
        message: "Only DRAFT freight can be updated"
      });
    }

    const allowedFields = [
      "source_location_id",
      "destination_location_id",
      "pickup_start",
      "pickup_end",
      "vehicle_type",
      "required_capacity",
      "capacity_unit",
      "goods_type",
      "packages",
      "rate",
      "fare",
      "source_radius_km",
      "destination_radius_km",
      "description"
    ];

    const updates = [];
    const values = [];

    for (const field of allowedFields) {
      if (!Object.prototype.hasOwnProperty.call(req.body, field)) {
        continue;
      }

      let value = req.body[field];

      if (typeof value === "string") {
        value = value.trim();
      }

      if (value === "") {
        value = null;
      }

      if (field === "vehicle_type" && value !== null) {
        value = String(value).toUpperCase();

        if (!allowedVehicleTypes.includes(value)) {
          return res.status(400).json({
            success: false,
            message: "Invalid vehicle_type",
            allowed_vehicle_types: allowedVehicleTypes
          });
        }
      }

      if (
        [
          "required_capacity",
          "packages",
          "rate",
          "fare",
          "source_radius_km",
          "destination_radius_km"
        ].includes(field)
      ) {
        if (!isValidNumber(value)) {
          return res.status(400).json({
            success: false,
            message: `${field} must be a valid non-negative number`
          });
        }

        if (value !== null) {
          value = Number(value);
        }
      }

      if (field === "packages" && value !== null) {
        if (!Number.isInteger(value)) {
          return res.status(400).json({
            success: false,
            message: "packages must be an integer"
          });
        }
      }

      if (
        ["pickup_start", "pickup_end"].includes(field) &&
        !isValidDate(value)
      ) {
        return res.status(400).json({
          success: false,
          message: `Invalid ${field}`
        });
      }

      if (field === "goods_type" && !value) {
        return res.status(400).json({
          success: false,
          message: "goods_type cannot be empty"
        });
      }

      if (
        ["source_location_id", "destination_location_id"].includes(field) &&
        !value
      ) {
        return res.status(400).json({
          success: false,
          message: `${field} cannot be empty`
        });
      }

      updates.push(`${field} = ?`);
      values.push(value);
    }

    if (!updates.length) {
      return res.status(400).json({
        success: false,
        message: "Please provide at least one field to update"
      });
    }

    const newSource =
      req.body.source_location_id ?? freight.source_location_id;

    const newDestination =
      req.body.destination_location_id ?? freight.destination_location_id;

    if (String(newSource) === String(newDestination)) {
      return res.status(400).json({
        success: false,
        message: "Source and destination locations must be different"
      });
    }

    // Check source location
    if (req.body.source_location_id !== undefined) {
      const [source] = await pool.execute(
        "SELECT id FROM locations WHERE id = ?",
        [newSource]
      );

      if (!source.length) {
        return res.status(404).json({
          success: false,
          message: "Source location not found"
        });
      }
    }

    // Check destination location
    if (req.body.destination_location_id !== undefined) {
      const [destination] = await pool.execute(
        "SELECT id FROM locations WHERE id = ?",
        [newDestination]
      );

      if (!destination.length) {
        return res.status(404).json({
          success: false,
          message: "Destination location not found"
        });
      }
    }

    const newPickupStart =
      req.body.pickup_start !== undefined
        ? req.body.pickup_start || null
        : freight.pickup_start;

    const newPickupEnd =
      req.body.pickup_end !== undefined
        ? req.body.pickup_end || null
        : freight.pickup_end;

    if (
      newPickupStart &&
      newPickupEnd &&
      new Date(newPickupEnd) < new Date(newPickupStart)
    ) {
      return res.status(400).json({
        success: false,
        message: "pickup_end cannot be before pickup_start"
      });
    }

    values.push(id);

    await pool.execute(
      `UPDATE freights
       SET ${updates.join(", ")},
           updated_at = NOW()
       WHERE id = ?`,
      values
    );

    const [updated] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    return res.json({
      success: true,
      message: "Freight updated successfully",
      data: updated[0]
    });

  } catch (error) {
    console.error("Update freight error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update freight"
    });
  }
};


// ==========================================
// UPDATE FREIGHT STATUS
// PATCH /api/v1/freights/:id/status
// ==========================================

exports.updateFreightStatus = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({
        success: false,
        message: "status is required"
      });
    }

    const newStatus = String(status).toUpperCase();

    if (!allowedStatuses.includes(newStatus)) {
      return res.status(400).json({
        success: false,
        message: "Invalid freight status",
        allowed_statuses: allowedStatuses
      });
    }

    const [rows] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [req.params.id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Freight not found"
      });
    }

    const freight = rows[0];

    if (!checkFreightOwnership(freight, userId, req)) {
      return res.status(403).json({
        success: false,
        message: "You cannot update this freight"
      });
    }

    await pool.execute(
      `UPDATE freights
       SET
         status = ?,
         published_at = CASE
           WHEN ? = 'PUBLISHED'
           THEN COALESCE(published_at, NOW())
           ELSE published_at
         END,
         closed_at = CASE
           WHEN ? = 'CLOSED'
           THEN NOW()
           ELSE closed_at
         END,
         updated_at = NOW()
       WHERE id = ?`,
      [newStatus, newStatus, newStatus, req.params.id]
    );

    const [updated] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [req.params.id]
    );

    return res.json({
      success: true,
      message: "Freight status updated successfully",
      data: updated[0]
    });

  } catch (error) {
    console.error("Update freight status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update freight status"
    });
  }
};


// ==========================================
// PUBLISH FREIGHT
// PATCH /api/v1/freights/:id/publish
// Only DRAFT freight can be published
// ==========================================

exports.publishFreight = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;

    const [rows] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Freight not found"
      });
    }

    const freight = rows[0];

    if (!checkFreightOwnership(freight, userId, req)) {
      return res.status(403).json({
        success: false,
        message: "You cannot publish this freight"
      });
    }

    if (freight.status !== "DRAFT") {
      return res.status(400).json({
        success: false,
        message: "Only DRAFT freight can be published"
      });
    }

    await pool.execute(
      `UPDATE freights
       SET status = 'PUBLISHED',
           published_at = NOW(),
           updated_at = NOW()
       WHERE id = ?`,
      [id]
    );

    const [updated] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    return res.json({
      success: true,
      message: "Freight published successfully",
      data: updated[0]
    });

  } catch (error) {
    console.error("Publish freight error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to publish freight"
    });
  }
};


// ==========================================
// CANCEL FREIGHT
// PATCH /api/v1/freights/:id/cancel
// ==========================================

exports.cancelFreight = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;

    const [rows] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Freight not found"
      });
    }

    const freight = rows[0];

    if (!checkFreightOwnership(freight, userId, req)) {
      return res.status(403).json({
        success: false,
        message: "You cannot cancel this freight"
      });
    }

    if (
      ["DELIVERED", "CLOSED", "CANCELLED"].includes(freight.status)
    ) {
      return res.status(400).json({
        success: false,
        message: `Freight cannot be cancelled from ${freight.status} status`
      });
    }

    await pool.execute(
      `UPDATE freights
       SET status = 'CANCELLED',
           updated_at = NOW()
       WHERE id = ?`,
      [id]
    );

    const [updated] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    return res.json({
      success: true,
      message: "Freight cancelled successfully",
      data: updated[0]
    });

  } catch (error) {
    console.error("Cancel freight error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel freight"
    });
  }
};


// ==========================================
// DELETE FREIGHT
// DELETE /api/v1/freights/:id
// Only DRAFT freight can be deleted
// ==========================================

exports.deleteFreight = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;

    const [rows] = await pool.execute(
      "SELECT * FROM freights WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Freight not found"
      });
    }

    const freight = rows[0];

    if (!checkFreightOwnership(freight, userId, req)) {
      return res.status(403).json({
        success: false,
        message: "You cannot delete this freight"
      });
    }

    if (freight.status !== "DRAFT") {
      return res.status(400).json({
        success: false,
        message: "Only DRAFT freight can be deleted"
      });
    }

    await pool.execute(
      "DELETE FROM freights WHERE id = ?",
      [id]
    );

    return res.json({
      success: true,
      message: "Freight deleted successfully"
    });

  } catch (error) {
    console.error("Delete freight error:", error);

    if (error.code === "ER_ROW_IS_REFERENCED_2") {
      return res.status(409).json({
        success: false,
        message: "Freight cannot be deleted because other records are linked to it"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to delete freight"
    });
  }
};
