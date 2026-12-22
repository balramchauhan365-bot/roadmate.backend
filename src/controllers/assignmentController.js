
const { pool } = require("../config/db");
const { randomUUID } = require("crypto");

const activeAssignmentStatuses = [
  "OFFERED",
  "REQUESTED",
  "ACCEPTED",
  "ASSIGNED"
];

const validStatuses = [
  "OFFERED",
  "REQUESTED",
  "ACCEPTED",
  "ASSIGNED",
  "REJECTED",
  "CANCELLED",
  "COMPLETED"
];

const getUserId = (req) =>
  req.user?.id || req.user?.userId || req.user?.user_id;

const getRole = (req) =>
  String(req.user?.role || "").toUpperCase();

const isAdmin = (req) => getRole(req) === "ADMIN";

const toKg = (capacity, unit = "KG") => {
  const value = Number(capacity || 0);
  const normalizedUnit = String(unit || "KG").toUpperCase();

  if (["TON", "TONNE"].includes(normalizedUnit)) return value * 1000;
  if (normalizedUnit === "QUINTAL") return value * 100;

  return value;
};

const sendError = (res, statusCode, message) =>
  res.status(statusCode).json({
    success: false,
    message
  });

const writeAuditLog = async (
  connection,
  req,
  action,
  entityId,
  oldValues,
  newValues
) => {
  await connection.execute(
    `INSERT INTO audit_logs
    (
      id, actor_user_id, action, entity_type, entity_id,
      old_values, new_values, ip_address, user_agent
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      getUserId(req) || null,
      action,
      "ASSIGNMENT",
      entityId,
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null,
      req.ip || null,
      req.get("user-agent") || null
    ]
  );
};

const canManageFreight = async (connection, req, freight) => {
  if (isAdmin(req)) return true;

  const userId = getUserId(req);
  if (!userId) return false;

  const [rows] = await connection.execute(
    `SELECT id FROM companies
     WHERE id = ? AND owner_user_id = ? AND is_active = 1
     LIMIT 1`,
    [freight.company_id, userId]
  );

  return rows.length > 0;
};

const getDriverForUser = async (connection, userId) => {
  const [rows] = await connection.execute(
    `SELECT id, user_id, company_id
     FROM drivers
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );

  return rows[0] || null;
};

const isAssignedDriver = async (connection, req, driverId) => {
  const driver = await getDriverForUser(connection, getUserId(req));
  return Boolean(driver && driver.id === driverId);
};

const getFreightById = async (connection, freightId, lock = false) => {
  const [rows] = await connection.execute(
    `SELECT * FROM freights
     WHERE id = ?
     LIMIT 1 ${lock ? "FOR UPDATE" : ""}`,
    [freightId]
  );

  return rows[0] || null;
};

// ====================================================
// 1. GET AVAILABLE FREIGHTS
// GET /api/v1/assignments/matching/freights
// ====================================================
exports.getAvailableFreights = async (req, res) => {
  try {
    const role = getRole(req);
    const userId = getUserId(req);

    let sql = `
      SELECT
        f.*,
        sl.city AS source_city,
        sl.state AS source_state,
        dl.city AS destination_city,
        dl.state AS destination_state,
        c.company_name
      FROM freights f
      LEFT JOIN locations sl ON sl.id = f.source_location_id
      LEFT JOIN locations dl ON dl.id = f.destination_location_id
      LEFT JOIN companies c ON c.id = f.company_id
      WHERE f.status = 'PUBLISHED'
    `;

    const params = [];

    if (role === "TRANSPORTER" || role === "BROKER") {
      sql += `
        AND f.company_id IN (
          SELECT id FROM companies
          WHERE owner_user_id = ? AND is_active = 1
        )
      `;
      params.push(userId);
    }

    if (role === "DRIVER") {
      const driver = await getDriverForUser(pool, userId);

      if (!driver) {
        return sendError(res, 404, "Your transporter has not added you as a driver yet. Give them your registered mobile number so they can add you from Drivers > Add driver.");
      }

      sql += ` AND f.company_id = ?`;
      params.push(driver.company_id);
    }

    sql += ` ORDER BY f.created_at DESC`;

    const [freights] = await pool.execute(sql, params);

    return res.status(200).json({
      success: true,
      count: freights.length,
      data: freights
    });
  } catch (error) {
    console.error("getAvailableFreights:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch available freights",
      error: error.message
    });
  }
};

// ====================================================
// 2. GET MATCHING OPTIONS
// GET /api/v1/assignments/matching/:freightId
// ====================================================
exports.getMatchingOptions = async (req, res) => {
  try {
    const { freightId } = req.params;

    const freight = await getFreightById(pool, freightId);

    if (!freight) {
      return sendError(res, 404, "Freight not found");
    }

    // ACCEPTED is also allowed to recover the existing
    // freight that has no assignment record.
    if (!["PUBLISHED", "OFFERED", "ACCEPTED"].includes(freight.status)) {
      return sendError(
        res,
        400,
        `Freight with status ${freight.status} cannot be matched`
      );
    }

    const allowed = await canManageFreight(pool, req, freight);

    if (!allowed) {
      return sendError(res, 403, "You are not allowed to match this freight");
    }

    const [vehicles] = await pool.execute(
      `SELECT
          v.*,
          d.id AS linked_driver_id,
          d.user_id AS linked_driver_user_id
       FROM vehicles v
       LEFT JOIN drivers d ON d.id = v.driver_id
       WHERE v.company_id = ?
         AND v.vehicle_type = ?
         AND v.is_active = 1
         AND v.verification_status = 'VERIFIED'
         AND v.status = 'ACTIVE_AVAILABLE'
       ORDER BY v.created_at DESC`,
      [freight.company_id, freight.vehicle_type]
    );

    const requiredCapacityKg = toKg(
      freight.required_capacity,
      freight.capacity_unit
    );

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const eligibleVehicles = vehicles.filter((vehicle) => {
      const capacityKg = toKg(vehicle.capacity, vehicle.capacity_unit);

      const datesValid = [
        vehicle.registration_expiry,
        vehicle.insurance_expiry,
        vehicle.fitness_expiry,
        vehicle.permit_expiry
      ].every((date) => {
        if (!date) return true;

        const expiry = new Date(date);
        expiry.setHours(0, 0, 0, 0);
        return expiry >= today;
      });

      return capacityKg >= requiredCapacityKg && datesValid;
    });

    const [drivers] = await pool.execute(
      `SELECT
          d.*,
          u.first_name,
          u.last_name,
          u.mobile,
          u.email,
          u.is_active AS user_is_active
       FROM drivers d
       INNER JOIN users u ON u.id = d.user_id
       WHERE d.company_id = ?
         AND d.is_active = 1
         AND d.verification_status = 'VERIFIED'
         AND d.availability_status = 'AVAILABLE'
         AND u.is_active = 1
       ORDER BY d.created_at DESC`,
      [freight.company_id]
    );

    const eligibleDrivers = drivers.filter((driver) => {
      if (!driver.license_expiry) return false;

      const expiry = new Date(driver.license_expiry);
      expiry.setHours(0, 0, 0, 0);

      return expiry >= today;
    });

    const [existingAssignments] = await pool.execute(
      `SELECT id, status
       FROM assignments
       WHERE freight_id = ?
         AND status IN (?, ?, ?, ?)`,
      [freightId, ...activeAssignmentStatuses]
    );

    return res.status(200).json({
      success: true,
      message: "Matching options fetched successfully",
      data: {
        freight,
        required_capacity_kg: requiredCapacityKg,
        eligible_vehicles: eligibleVehicles,
        eligible_drivers: eligibleDrivers,
        has_active_assignment: existingAssignments.length > 0,
        existing_assignments: existingAssignments
      }
    });
  } catch (error) {
    console.error("getMatchingOptions:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch matching options",
      error: error.message
    });
  }
};

// ====================================================
// 3. CREATE ASSIGNMENT
// POST /api/v1/assignments
// ====================================================
exports.createAssignment = async (req, res) => {
  let connection;

  try {
    const { freight_id, driver_id, vehicle_id } = req.body;

    if (!freight_id || !driver_id || !vehicle_id) {
      return sendError(
        res,
        400,
        "freight_id, driver_id and vehicle_id are required"
      );
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const freight = await getFreightById(connection, freight_id, true);

    if (!freight) {
      await connection.rollback();
      return sendError(res, 404, "Freight not found");
    }

    const allowed = req._driverRequest ? true : await canManageFreight(connection, req, freight);

    if (!allowed) {
      await connection.rollback();
      return sendError(res, 403, "You are not allowed to assign this freight");
    }

    // FIX: ACCEPTED status is also allowed.
    if (!["PUBLISHED", "OFFERED", "ACCEPTED"].includes(freight.status)) {
      await connection.rollback();

      return sendError(
        res,
        400,
        `Freight with status ${freight.status} cannot be assigned`
      );
    }

    const [existingAssignments] = await connection.execute(
      `SELECT id
       FROM assignments
       WHERE freight_id = ?
         AND status IN (?, ?, ?, ?)
       LIMIT 1
       FOR UPDATE`,
      [freight_id, ...activeAssignmentStatuses]
    );

    if (existingAssignments.length > 0) {
      await connection.rollback();

      return sendError(
        res,
        409,
        "This freight already has an active assignment"
      );
    }

    const [vehicleRows] = await connection.execute(
      `SELECT * FROM vehicles
       WHERE id = ?
       LIMIT 1
       FOR UPDATE`,
      [vehicle_id]
    );

    const vehicle = vehicleRows[0];

    if (!vehicle) {
      await connection.rollback();
      return sendError(res, 404, "Vehicle not found");
    }

    if (
      vehicle.company_id !== freight.company_id ||
      Number(vehicle.is_active) !== 1 ||
      vehicle.verification_status !== "VERIFIED" ||
      vehicle.status !== "ACTIVE_AVAILABLE"
    ) {
      await connection.rollback();

      return sendError(
        res,
        400,
        "Vehicle is not eligible for this freight"
      );
    }

    const [rideClash] = await connection.execute(
      `SELECT r.id FROM rides r JOIN ride_bookings b ON b.ride_id = r.id
       WHERE r.vehicle_id = ? AND r.status IN ('OPEN','DEPARTED') AND b.status IN ('ACCEPTED','PICKED_UP')
         AND ABS(TIMESTAMPDIFF(HOUR, r.departure_at, COALESCE(?, NOW()))) < 24 LIMIT 1`,
      [vehicle_id, freight.pickup_start || null]);
    if (rideClash.length) {
      await connection.rollback();
      return sendError(res, 409, "Vehicle already has shared-space bookings around this time");
    }

    if (vehicle.vehicle_type !== freight.vehicle_type) {
      await connection.rollback();

      return sendError(
        res,
        400,
        "Vehicle type does not match freight requirement"
      );
    }

    const requiredCapacityKg = toKg(
      freight.required_capacity,
      freight.capacity_unit
    );

    const vehicleCapacityKg = toKg(
      vehicle.capacity,
      vehicle.capacity_unit
    );

    if (vehicleCapacityKg < requiredCapacityKg) {
      await connection.rollback();

      return sendError(
        res,
        400,
        `Vehicle capacity is insufficient. Required: ${requiredCapacityKg} KG, Available: ${vehicleCapacityKg} KG`
      );
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const vehicleExpiryFields = [
      ["registration_expiry", vehicle.registration_expiry],
      ["insurance_expiry", vehicle.insurance_expiry],
      ["fitness_expiry", vehicle.fitness_expiry],
      ["permit_expiry", vehicle.permit_expiry]
    ];

    for (const [field, expiryValue] of vehicleExpiryFields) {
      if (!expiryValue) continue;

      const expiry = new Date(expiryValue);
      expiry.setHours(0, 0, 0, 0);

      if (expiry < today) {
        await connection.rollback();

        return sendError(
          res,
          400,
          `Vehicle ${field.replaceAll("_", " ")} has expired`
        );
      }
    }

    const [driverRows] = await connection.execute(
      `SELECT
          d.*,
          u.is_active AS user_is_active
       FROM drivers d
       INNER JOIN users u ON u.id = d.user_id
       WHERE d.id = ?
       LIMIT 1
       FOR UPDATE`,
      [driver_id]
    );

    const driver = driverRows[0];

    if (!driver) {
      await connection.rollback();
      return sendError(res, 404, "Driver not found");
    }

    if (
      driver.company_id !== freight.company_id ||
      Number(driver.is_active) !== 1 ||
      Number(driver.user_is_active) !== 1 ||
      driver.verification_status !== "VERIFIED" ||
      driver.availability_status !== "AVAILABLE"
    ) {
      await connection.rollback();

      return sendError(
        res,
        400,
        "Driver is not eligible. Driver must be active, verified and available"
      );
    }

    if (vehicle.driver_id && vehicle.driver_id !== driver.id) {
      await connection.rollback();

      return sendError(
        res,
        400,
        "Selected driver is not linked with this vehicle"
      );
    }

    if (!driver.license_expiry) {
      await connection.rollback();

      return sendError(res, 400, "Driver license expiry date is missing");
    }

    const licenseExpiry = new Date(driver.license_expiry);
    licenseExpiry.setHours(0, 0, 0, 0);

    if (licenseExpiry < today) {
      await connection.rollback();
      return sendError(res, 400, "Driver license has expired");
    }

    const [driverConflicts] = await connection.execute(
      `SELECT id
       FROM assignments
       WHERE driver_id = ?
         AND status IN (?, ?, ?, ?)
       LIMIT 1
       FOR UPDATE`,
      [driver_id, ...activeAssignmentStatuses]
    );

    if (driverConflicts.length > 0) {
      await connection.rollback();

      return sendError(
        res,
        409,
        "Driver already has an active assignment"
      );
    }

    const [vehicleConflicts] = await connection.execute(
      `SELECT id
       FROM assignments
       WHERE vehicle_id = ?
         AND status IN (?, ?, ?, ?)
       LIMIT 1
       FOR UPDATE`,
      [vehicle_id, ...activeAssignmentStatuses]
    );

    if (vehicleConflicts.length > 0) {
      await connection.rollback();

      return sendError(
        res,
        409,
        "Vehicle already has an active assignment"
      );
    }

    const assignmentId = randomUUID();

    await connection.execute(
      `INSERT INTO assignments
      (
        id, freight_id, driver_id, vehicle_id,
        assigned_by_user_id, status, offered_at,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW(), NOW())`,
      [
        assignmentId,
        freight_id,
        driver_id,
        vehicle_id,
        getUserId(req),
        req._driverRequest ? "REQUESTED" : "OFFERED"
      ]
    );

    await connection.execute(
      `UPDATE freights
       SET status = 'OFFERED', updated_at = NOW()
       WHERE id = ?`,
      [freight_id]
    );

    await writeAuditLog(
      connection,
      req,
      "ASSIGNMENT_CREATED",
      assignmentId,
      null,
      {
        freight_id,
        driver_id,
        vehicle_id,
        status: "OFFERED"
      }
    );

    await connection.commit();

    return res.status(201).json({
      success: true,
      message: "Assignment offer created successfully",
      data: {
        id: assignmentId,
        freight_id,
        driver_id,
        vehicle_id,
        status: "OFFERED"
      }
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("createAssignment:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create assignment",
      error: error.message
    });
  } finally {
    if (connection) connection.release();
  }
};

// ====================================================
// 4. GET ALL ASSIGNMENTS
// GET /api/v1/assignments
// ====================================================
exports.getAssignments = async (req, res) => {
  try {
    const role = getRole(req);
    const userId = getUserId(req);

    const { status, freight_id, driver_id, vehicle_id } = req.query;

    let sql = `
      SELECT
        a.*,
        f.freight_id AS freight_number,
        f.status AS freight_status,
        f.goods_type,
        sl.city AS source_city,
        dl.city AS destination_city,
        f.vehicle_type,
        f.required_capacity,
        f.capacity_unit,
        d.user_id AS driver_user_id,
        du.first_name AS driver_first_name,
        du.last_name AS driver_last_name,
        v.vehicle_number,
        c.company_name
      FROM assignments a
      INNER JOIN freights f ON f.id = a.freight_id
      LEFT JOIN locations sl ON sl.id = f.source_location_id
      LEFT JOIN locations dl ON dl.id = f.destination_location_id
      INNER JOIN drivers d ON d.id = a.driver_id
      INNER JOIN users du ON du.id = d.user_id
      INNER JOIN vehicles v ON v.id = a.vehicle_id
      INNER JOIN companies c ON c.id = f.company_id
      WHERE 1 = 1
    `;

    const params = [];

    if (role === "DRIVER") {
      const driver = await getDriverForUser(pool, userId);

      if (!driver) {
        return sendError(res, 404, "Your transporter has not added you as a driver yet. Give them your registered mobile number so they can add you from Drivers > Add driver.");
      }

      sql += ` AND a.driver_id = ?`;
      params.push(driver.id);
    } else if (role !== "ADMIN") {
      sql += `
        AND f.company_id IN (
          SELECT id FROM companies
          WHERE owner_user_id = ? AND is_active = 1
        )
      `;
      params.push(userId);
    }

    if (status) {
      const normalizedStatus = String(status).toUpperCase();

      if (!validStatuses.includes(normalizedStatus)) {
        return sendError(res, 400, "Invalid assignment status filter");
      }

      sql += ` AND a.status = ?`;
      params.push(normalizedStatus);
    }

    if (freight_id) {
      sql += ` AND a.freight_id = ?`;
      params.push(freight_id);
    }

    if (driver_id && role !== "DRIVER") {
      sql += ` AND a.driver_id = ?`;
      params.push(driver_id);
    }

    if (vehicle_id) {
      sql += ` AND a.vehicle_id = ?`;
      params.push(vehicle_id);
    }

    sql += ` ORDER BY a.created_at DESC`;

    const [assignments] = await pool.execute(sql, params);

    return res.status(200).json({
      success: true,
      count: assignments.length,
      data: assignments
    });
  } catch (error) {
    console.error("getAssignments:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch assignments",
      error: error.message
    });
  }
};

// ====================================================
// 5. GET ASSIGNMENT BY ID
// GET /api/v1/assignments/:id
// ====================================================
exports.getAssignmentById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT
          a.*,
          f.freight_id AS freight_number,
          f.status AS freight_status,
          f.company_id,
          f.vehicle_type,
          f.required_capacity,
          f.capacity_unit,
          d.user_id AS driver_user_id,
          d.license_number,
          d.license_expiry,
          du.first_name AS driver_first_name,
          du.last_name AS driver_last_name,
          du.mobile AS driver_mobile,
          v.vehicle_number,
          v.vehicle_type AS assigned_vehicle_type,
          v.capacity AS vehicle_capacity,
          v.capacity_unit AS vehicle_capacity_unit,
          c.company_name
       FROM assignments a
       INNER JOIN freights f ON f.id = a.freight_id
       INNER JOIN drivers d ON d.id = a.driver_id
       INNER JOIN users du ON du.id = d.user_id
       INNER JOIN vehicles v ON v.id = a.vehicle_id
       INNER JOIN companies c ON c.id = f.company_id
       WHERE a.id = ?
       LIMIT 1`,
      [id]
    );

    const assignment = rows[0];

    if (!assignment) {
      return sendError(res, 404, "Assignment not found");
    }

    if (!isAdmin(req)) {
      const role = getRole(req);

      if (role === "DRIVER") {
        const driver = await getDriverForUser(pool, getUserId(req));

        if (!driver || driver.id !== assignment.driver_id) {
          return sendError(
            res,
            403,
            "You are not allowed to view this assignment"
          );
        }
      } else {
        const [companies] = await pool.execute(
          `SELECT id FROM companies
           WHERE id = ?
             AND owner_user_id = ?
             AND is_active = 1
           LIMIT 1`,
          [assignment.company_id, getUserId(req)]
        );

        if (companies.length === 0) {
          return sendError(
            res,
            403,
            "You are not allowed to view this assignment"
          );
        }
      }
    }

    return res.status(200).json({
      success: true,
      data: assignment
    });
  } catch (error) {
    console.error("getAssignmentById:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch assignment",
      error: error.message
    });
  }
};

// ====================================================
// 6. UPDATE ASSIGNMENT STATUS
// PATCH /api/v1/assignments/:id/status
// ====================================================
exports.updateAssignmentStatus = async (req, res) => {
  let connection;

  try {
    const { id } = req.params;
    const { status } = req.body;
    let rejection_reason = req.body.rejection_reason;

    const newStatus = String(status || "").toUpperCase();

    if (!newStatus || !validStatuses.includes(newStatus)) {
      return sendError(
        res,
        400,
        `Invalid status. Allowed: ${validStatuses.join(", ")}`
      );
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [assignmentRows] = await connection.execute(
      `SELECT
          a.*,
          f.company_id,
          f.status AS freight_status
       FROM assignments a
       INNER JOIN freights f ON f.id = a.freight_id
       WHERE a.id = ?
       LIMIT 1
       FOR UPDATE`,
      [id]
    );

    const assignment = assignmentRows[0];

    if (!assignment) {
      await connection.rollback();
      return sendError(res, 404, "Assignment not found");
    }

    const oldStatus = assignment.status;
    const role = getRole(req);

    const driverActions = ["REQUESTED", "ACCEPTED", "REJECTED"];

    // REJECTED permission added for freight owner and admin.
    const ownerActions = [
      "ACCEPTED",
      "ASSIGNED",
      "REJECTED",
      "CANCELLED",
      "COMPLETED"
    ];

    let isDriver = false;
    let isOwner = false;

    if (role === "DRIVER") {
      isDriver = await isAssignedDriver(
        connection,
        req,
        assignment.driver_id
      );
    } else if (role === "ADMIN") {
      isOwner = true;
    } else {
      const [companies] = await connection.execute(
        `SELECT id FROM companies
         WHERE id = ?
           AND owner_user_id = ?
           AND is_active = 1
         LIMIT 1`,
        [assignment.company_id, getUserId(req)]
      );

      isOwner = companies.length > 0;
    }

    if (!isDriver && !isOwner) {
      await connection.rollback();

      return sendError(
        res,
        403,
        "You are not allowed to update this assignment"
      );
    }

    if (oldStatus === newStatus) {
      await connection.rollback();

      return sendError(res, 400, `Assignment is already ${newStatus}`);
    }

    const transitions = {
      OFFERED: ["REQUESTED", "ACCEPTED", "REJECTED", "CANCELLED"],
      REQUESTED: ["ACCEPTED", "REJECTED", "CANCELLED"],
      ACCEPTED: ["ASSIGNED", "CANCELLED"],
      ASSIGNED: ["CANCELLED", "COMPLETED"],
      REJECTED: [],
      CANCELLED: [],
      COMPLETED: []
    };

    if (!transitions[oldStatus]?.includes(newStatus)) {
      await connection.rollback();

      return sendError(
        res,
        400,
        `Status cannot be changed from ${oldStatus} to ${newStatus}`
      );
    }

    if (isDriver && !driverActions.includes(newStatus)) {
      await connection.rollback();

      return sendError(
        res,
        403,
        "Driver can only request, accept or reject an assignment"
      );
    }

    if (isOwner && !ownerActions.includes(newStatus)) {
      await connection.rollback();

      return sendError(
        res,
        403,
        "Only the freight owner or admin can perform this action"
      );
    }

    if (
      newStatus === "COMPLETED" &&
      !["DELIVERED", "CLOSED"].includes(assignment.freight_status)
    ) {
      await connection.rollback();

      return sendError(
        res,
        400,
        "Complete the trip and deliver the freight through the Trip workflow first"
      );
    }

    if (newStatus === "REJECTED" && isDriver && !rejection_reason) {
      rejection_reason = "Declined by driver";
    }

    const updateFields = ["status = ?", "updated_at = NOW()"];
    const updateParams = [newStatus];

    if (newStatus === "ACCEPTED") {
      updateFields.push("accepted_at = NOW()");
    }

    if (newStatus === "ASSIGNED") {
      updateFields.push("assigned_at = NOW()");
    }

    if (newStatus === "REJECTED") {
      updateFields.push("rejected_at = NOW()");
      updateFields.push("rejection_reason = ?");
      updateParams.push(rejection_reason || null);
    }

    if (newStatus === "COMPLETED") {
      updateFields.push("completed_at = NOW()");
    }

    updateParams.push(id);

    await connection.execute(
      `UPDATE assignments
       SET ${updateFields.join(", ")}
       WHERE id = ?`,
      updateParams
    );

    if (newStatus === "ASSIGNED") {
      await connection.execute(
        `UPDATE vehicles
         SET status = 'ASSIGNED', updated_at = NOW()
         WHERE id = ?`,
        [assignment.vehicle_id]
      );

      await connection.execute(
        `UPDATE drivers
         SET availability_status = 'BUSY', updated_at = NOW()
         WHERE id = ?`,
        [assignment.driver_id]
      );

      await connection.execute(
        `UPDATE freights
         SET status = 'ASSIGNED', updated_at = NOW()
         WHERE id = ?`,
        [assignment.freight_id]
      );
    }

    if (newStatus === "ACCEPTED") {
      await connection.execute(
        `UPDATE freights
         SET status = 'ACCEPTED', updated_at = NOW()
         WHERE id = ?`,
        [assignment.freight_id]
      );
    }

    if (newStatus === "REJECTED" || newStatus === "CANCELLED") {
      if (oldStatus === "ASSIGNED") {
        await connection.execute(
          `UPDATE vehicles
           SET status = 'ACTIVE_AVAILABLE', updated_at = NOW()
           WHERE id = ?`,
          [assignment.vehicle_id]
        );

        await connection.execute(
          `UPDATE drivers
           SET availability_status = 'AVAILABLE', updated_at = NOW()
           WHERE id = ?`,
          [assignment.driver_id]
        );
      }

      const [otherActiveAssignments] = await connection.execute(
        `SELECT id
         FROM assignments
         WHERE freight_id = ?
           AND id <> ?
           AND status IN (?, ?, ?, ?)
         LIMIT 1`,
        [
          assignment.freight_id,
          id,
          ...activeAssignmentStatuses
        ]
      );

      if (otherActiveAssignments.length === 0) {
        await connection.execute(
          `UPDATE freights
           SET status = 'PUBLISHED', updated_at = NOW()
           WHERE id = ?
             AND status NOT IN ('CANCELLED', 'DELIVERED', 'CLOSED')`,
          [assignment.freight_id]
        );
      }
    }

    if (newStatus === "COMPLETED") {
      await connection.execute(
        `UPDATE vehicles
         SET status = 'ACTIVE_AVAILABLE', updated_at = NOW()
         WHERE id = ?`,
        [assignment.vehicle_id]
      );

      await connection.execute(
        `UPDATE drivers
         SET availability_status = 'AVAILABLE', updated_at = NOW()
         WHERE id = ?`,
        [assignment.driver_id]
      );
    }

    await writeAuditLog(
      connection,
      req,
      "ASSIGNMENT_STATUS_UPDATED",
      id,
      { status: oldStatus },
      {
        status: newStatus,
        rejection_reason: rejection_reason || null
      }
    );

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: `Assignment status updated to ${newStatus}`,
      data: {
        id,
        old_status: oldStatus,
        new_status: newStatus
      }
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("updateAssignmentStatus:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update assignment status",
      error: error.message
    });
  } finally {
    if (connection) connection.release();
  }
};


// ====================================================
// DRIVER REQUESTS A PUBLISHED FREIGHT
// POST /api/v1/assignments/request  { freight_id, vehicle_id? }
// Creates a REQUESTED assignment that the transporter accepts/confirms.
// ====================================================
exports.requestFreight = async (req, res) => {
  try {
    const { freight_id } = req.body || {};
    if (!freight_id) return sendError(res, 400, "freight_id is required");

    const driver = await getDriverForUser(pool, getUserId(req));
    if (!driver) {
      return sendError(res, 404, "Your transporter has not added you as a driver yet. Give them your registered mobile number so they can add you from Drivers > Add driver.");
    }

    let vehicleId = req.body.vehicle_id;
    if (!vehicleId) {
      const [freights] = await pool.execute("SELECT vehicle_type FROM freights WHERE id = ? LIMIT 1", [freight_id]);
      if (!freights[0]) return sendError(res, 404, "Freight not found");
      const [vehicles] = await pool.execute(
        `SELECT id FROM vehicles
         WHERE company_id = ? AND driver_id = ? AND vehicle_type = ? AND is_active = 1
           AND verification_status = 'VERIFIED' AND status = 'ACTIVE_AVAILABLE'
         ORDER BY created_at DESC LIMIT 1`,
        [driver.company_id, driver.id, freights[0].vehicle_type]
      );
      if (!vehicles[0]) {
        return sendError(res, 400, "No verified vehicle of the required type is linked to you. Ask your transporter to add or link one.");
      }
      vehicleId = vehicles[0].id;
    }

    req._driverRequest = true;
    req.body = { freight_id, driver_id: driver.id, vehicle_id: vehicleId };
    return exports.createAssignment(req, res);
  } catch (error) {
    console.error("requestFreight:", error);
    return sendError(res, 500, "Failed to request freight");
  }
};
