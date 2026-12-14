
const { pool } = require("../config/db");
const { randomUUID } = require("crypto");

// Allowed Trip Statuses
const validStatuses = [
  "ASSIGNED",
  "PICKUP_STARTED",
  "PICKED_UP",
  "IN_TRANSIT",
  "DELIVERED",
  "CLOSED",
  "CANCELLED"
];

// Allowed Trip Status Transitions
const statusTransitions = {
  ASSIGNED: ["PICKUP_STARTED", "CANCELLED"],
  PICKUP_STARTED: ["PICKED_UP", "CANCELLED"],
  PICKED_UP: ["IN_TRANSIT", "CANCELLED"],
  IN_TRANSIT: ["DELIVERED"],
  DELIVERED: ["CLOSED"],
  CLOSED: [],
  CANCELLED: []
};

// Status timestamps available in trips table
const statusTimestampColumns = {
  PICKUP_STARTED: "pickup_started_at",
  PICKED_UP: "picked_up_at",
  IN_TRANSIT: "in_transit_at",
  DELIVERED: "delivered_at",
  CLOSED: "closed_at"
};

// Create Trip from an ASSIGNED assignment
const createTrip = async (assignmentId) => {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [assignments] = await connection.execute(
      `SELECT
        id,
        freight_id,
        driver_id,
        vehicle_id,
        status
       FROM assignments
       WHERE id = ?
       FOR UPDATE`,
      [assignmentId]
    );

    if (assignments.length === 0) {
      throw new Error("Assignment not found");
    }

    const assignment = assignments[0];

    if (assignment.status !== "ASSIGNED") {
      throw new Error("Only ASSIGNED assignments can create a trip");
    }

    const [existingTrips] = await connection.execute(
      `SELECT id FROM trips WHERE assignment_id = ? LIMIT 1`,
      [assignmentId]
    );

    if (existingTrips.length > 0) {
      throw new Error("Trip already exists for this assignment");
    }

    const tripId = randomUUID();

    await connection.execute(
      `INSERT INTO trips (
        id,
        assignment_id,
        freight_id,
        driver_id,
        vehicle_id,
        status
      ) VALUES (?, ?, ?, ?, ?, 'ASSIGNED')`,
      [
        tripId,
        assignment.id,
        assignment.freight_id,
        assignment.driver_id,
        assignment.vehicle_id
      ]
    );

    await connection.commit();

    return await getTripById(tripId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

// Get Trip by ID
const getTripById = async (tripId) => {
  const [rows] = await pool.execute(
    `SELECT
      t.*,
      f.freight_id AS freight_number,
      f.status AS freight_status,
      d.license_number,
      du.first_name AS driver_first_name,
      du.last_name AS driver_last_name,
      du.mobile AS driver_mobile,
      f.goods_type,
      sl.city AS source_city,
      dl.city AS destination_city,
      v.vehicle_number,
      v.vehicle_type,
      b.id AS bilty_record_id
     FROM trips t
     LEFT JOIN freights f ON f.id = t.freight_id
     LEFT JOIN drivers d ON d.id = t.driver_id
     LEFT JOIN users du ON du.id = d.user_id
     LEFT JOIN locations sl ON sl.id = f.source_location_id
     LEFT JOIN locations dl ON dl.id = f.destination_location_id
     LEFT JOIN vehicles v ON v.id = t.vehicle_id
     LEFT JOIN bilties b ON b.id = t.bilty_id
     WHERE t.id = ?
     LIMIT 1`,
    [tripId]
  );

  return rows[0] || null;
};

// Get Trip by Assignment ID
const getTripByAssignmentId = async (assignmentId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM trips
     WHERE assignment_id = ?
     LIMIT 1`,
    [assignmentId]
  );

  return rows[0] || null;
};

// Get all Trips with optional filters
const getAllTrips = async (filters = {}) => {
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
    LEFT JOIN freights f ON f.id = t.freight_id
    LEFT JOIN drivers d ON d.id = t.driver_id
     LEFT JOIN users du ON du.id = d.user_id
     LEFT JOIN locations sl ON sl.id = f.source_location_id
     LEFT JOIN locations dl ON dl.id = f.destination_location_id
    LEFT JOIN vehicles v ON v.id = t.vehicle_id
    WHERE 1 = 1
  `;

  const params = [];

  if (filters.status) {
    if (!validStatuses.includes(filters.status)) {
      throw new Error("Invalid trip status");
    }

    sql += " AND t.status = ?";
    params.push(filters.status);
  }

  if (filters.driver_id) {
    sql += " AND t.driver_id = ?";
    params.push(filters.driver_id);
  }

  if (filters.vehicle_id) {
    sql += " AND t.vehicle_id = ?";
    params.push(filters.vehicle_id);
  }

  if (filters.freight_id) {
    sql += " AND t.freight_id = ?";
    params.push(filters.freight_id);
  }

  if (filters.assignment_id) {
    sql += " AND t.assignment_id = ?";
    params.push(filters.assignment_id);
  }

  sql += " ORDER BY t.created_at DESC";

  const [rows] = await pool.execute(sql, params);
  return rows;
};

// Update Trip Status with transaction and state validation
const updateTripStatus = async (tripId, newStatus, notes = null) => {
  if (!validStatuses.includes(newStatus)) {
    throw new Error("Invalid trip status");
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT * FROM trips WHERE id = ? FOR UPDATE`,
      [tripId]
    );

    if (rows.length === 0) {
      throw new Error("Trip not found");
    }

    const trip = rows[0];

    if (!statusTransitions[trip.status].includes(newStatus)) {
      throw new Error(
        `Cannot change trip status from ${trip.status} to ${newStatus}`
      );
    }

    const timestampColumn = statusTimestampColumns[newStatus];

    let updateSql = `
      UPDATE trips
      SET status = ?,
          notes = COALESCE(?, notes)
    `;

    if (timestampColumn) {
      updateSql += `, ${timestampColumn} = CURRENT_TIMESTAMP`;
    }

    updateSql += ` WHERE id = ?`;

    await connection.execute(updateSql, [
      newStatus,
      notes,
      tripId
    ]);

    // Keep the freight lifecycle in step with the trip (PRD: controlled freight state machine).
    const freightStatusByTrip = {
      PICKUP_STARTED: "PICKUP_STARTED",
      PICKED_UP: "PICKED_UP",
      IN_TRANSIT: "IN_TRANSIT",
      DELIVERED: "DELIVERED",
      CLOSED: "CLOSED",
      CANCELLED: "PUBLISHED"
    };

    if (freightStatusByTrip[newStatus]) {
      try {
      await connection.execute(
        `UPDATE freights
         SET status = ?,
             closed_at = CASE WHEN ? = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE closed_at END
         WHERE id = ?`,
        [freightStatusByTrip[newStatus], freightStatusByTrip[newStatus], trip.freight_id]
      );
      } catch (syncError) {
        // Never block a trip update if an older database does not accept this freight status.
        console.warn("Freight status sync skipped:", syncError.message);
      }
    }

    // Complete assignment and release resources only after trip closure.
    if (newStatus === "CLOSED") {
      await connection.execute(
        `UPDATE assignments
         SET status = 'COMPLETED',
             completed_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [trip.assignment_id]
      );

      await connection.execute(
        `UPDATE vehicles
         SET status = 'ACTIVE_AVAILABLE'
         WHERE id = ?`,
        [trip.vehicle_id]
      );

      await connection.execute(
        `UPDATE drivers
         SET availability_status = 'AVAILABLE'
         WHERE id = ?`,
        [trip.driver_id]
      );
    }

    // Cancellation is permitted only before the trip reaches IN_TRANSIT.
    if (newStatus === "CANCELLED") {
      await connection.execute(
        `UPDATE assignments
         SET status = 'CANCELLED'
         WHERE id = ?`,
        [trip.assignment_id]
      );

      await connection.execute(
        `UPDATE vehicles
         SET status = 'ACTIVE_AVAILABLE'
         WHERE id = ?`,
        [trip.vehicle_id]
      );

      await connection.execute(
        `UPDATE drivers
         SET availability_status = 'AVAILABLE'
         WHERE id = ?`,
        [trip.driver_id]
      );
    }

    await connection.commit();

    return await getTripById(tripId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

// Update optional Bilty link
const updateTripBilty = async (tripId, biltyId) => {
  const [result] = await pool.execute(
    `UPDATE trips
     SET bilty_id = ?
     WHERE id = ?`,
    [biltyId, tripId]
  );

  if (result.affectedRows === 0) {
    throw new Error("Trip not found");
  }

  return await getTripById(tripId);
};

// Update Trip Notes
const updateTripNotes = async (tripId, notes) => {
  const [result] = await pool.execute(
    `UPDATE trips
     SET notes = ?
     WHERE id = ?`,
    [notes, tripId]
  );

  if (result.affectedRows === 0) {
    throw new Error("Trip not found");
  }

  return await getTripById(tripId);
};

module.exports = {
  validStatuses,
  statusTransitions,
  createTrip,
  getTripById,
  getTripByAssignmentId,
  getAllTrips,
  updateTripStatus,
  updateTripBilty,
  updateTripNotes
};
