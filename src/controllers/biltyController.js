const { pool } = require("../config/db");
const { randomUUID, randomBytes } = require("crypto");

const allowedStatuses = [
  "DRAFT",
  "ASSIGNED",
  "IN_TRANSIT",
  "DELIVERED",
  "CLOSED",
  "CANCELLED"
];

const allowedWeightUnits = ["KG", "TON", "QUINTAL"];

const getUserId = (req) => req.user?.id || req.user?.userId;

const isAdmin = (req) => req.user?.role === "ADMIN";

const isValidNumber = (value) =>
  value === null ||
  value === undefined ||
  value === "" ||
  (Number.isFinite(Number(value)) && Number(value) >= 0);

const generateBiltyNumber = () =>
  `BLT-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;

const getBiltyAccess = async (req, companyId) => {
  if (isAdmin(req)) return true;

  const [rows] = await pool.execute(
    `SELECT id FROM companies
     WHERE id = ? AND owner_user_id = ? AND is_active = 1`,
    [companyId, getUserId(req)]
  );

  return rows.length > 0;
};

const validateLocation = async (locationId) => {
  const [rows] = await pool.execute(
    "SELECT id FROM locations WHERE id = ?",
    [locationId]
  );

  return rows.length > 0;
};

const validateCompanyVehicle = async (vehicleId, companyId) => {
  if (!vehicleId) return true;

  const [rows] = await pool.execute(
    "SELECT id FROM vehicles WHERE id = ? AND company_id = ?",
    [vehicleId, companyId]
  );

  return rows.length > 0;
};

const validateCompanyDriver = async (driverId, companyId) => {
  if (!driverId) return true;

  const [rows] = await pool.execute(
    "SELECT id FROM drivers WHERE id = ? AND company_id = ?",
    [driverId, companyId]
  );

  return rows.length > 0;
};

const validateFreight = async (freightId, companyId) => {
  if (!freightId) return true;

  const [rows] = await pool.execute(
    "SELECT id FROM freights WHERE id = ? AND company_id = ?",
    [freightId, companyId]
  );

  return rows.length > 0;
};

// CREATE BILTY
exports.createBilty = async (req, res) => {
  try {
    const {
      freight_id,
      company_id,
      consignor_name,
      consignee_name,
      pickup_location_id,
      destination_location_id,
      vehicle_id,
      driver_id,
      goods_type,
      packages,
      weight,
      weight_unit = "KG",
      declared_value,
      freight_charge,
      other_charges,
      pod_document_id
    } = req.body;

    if (
      !company_id ||
      !consignor_name ||
      !consignee_name ||
      !pickup_location_id ||
      !destination_location_id ||
      !goods_type
    ) {
      return res.status(400).json({
        success: false,
        message:
          "company_id, consignor_name, consignee_name, pickup_location_id, destination_location_id and goods_type are required"
      });
    }

    if (pickup_location_id === destination_location_id) {
      return res.status(400).json({
        success: false,
        message: "Pickup and destination locations cannot be same"
      });
    }

    if (!allowedWeightUnits.includes(weight_unit)) {
      return res.status(400).json({
        success: false,
        message: "Invalid weight_unit. Allowed: KG, TON, QUINTAL"
      });
    }

    const numericFields = {
      packages,
      weight,
      declared_value,
      freight_charge,
      other_charges
    };

    for (const [field, value] of Object.entries(numericFields)) {
      if (!isValidNumber(value)) {
        return res.status(400).json({
          success: false,
          message: `${field} must be a valid non-negative number`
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

    const hasAccess = await getBiltyAccess(req, company_id);

    if (!hasAccess) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to create bilty for this company"
      });
    }

    const pickupExists = await validateLocation(pickup_location_id);
    const destinationExists = await validateLocation(destination_location_id);

    if (!pickupExists || !destinationExists) {
      return res.status(404).json({
        success: false,
        message: "Pickup or destination location not found"
      });
    }

    if (!(await validateCompanyVehicle(vehicle_id, company_id))) {
      return res.status(400).json({
        success: false,
        message: "Vehicle not found in this company"
      });
    }

    if (!(await validateCompanyDriver(driver_id, company_id))) {
      return res.status(400).json({
        success: false,
        message: "Driver not found in this company"
      });
    }

    if (!(await validateFreight(freight_id, company_id))) {
      return res.status(400).json({
        success: false,
        message: "Freight not found in this company"
      });
    }

    const freightCharge = Number(freight_charge || 0);
    const otherCharges = Number(other_charges || 0);
    const totalCharges = freightCharge + otherCharges;

    const id = randomUUID();
    const biltyNumber = generateBiltyNumber();

    await pool.execute(
      `INSERT INTO bilties (
        id,
        bilty_number,
        freight_id,
        company_id,
        consignor_name,
        consignee_name,
        pickup_location_id,
        destination_location_id,
        vehicle_id,
        driver_id,
        goods_type,
        packages,
        weight,
        weight_unit,
        declared_value,
        freight_charge,
        other_charges,
        total_charges,
        status,
        pod_document_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
      [
        id,
        biltyNumber,
        freight_id || null,
        company_id,
        consignor_name.trim(),
        consignee_name.trim(),
        pickup_location_id,
        destination_location_id,
        vehicle_id || null,
        driver_id || null,
        goods_type.trim(),
        packages === "" || packages === undefined ? null : packages,
        weight === "" || weight === undefined ? null : weight,
        weight_unit,
        declared_value === "" || declared_value === undefined
          ? null
          : declared_value,
        freight_charge === "" || freight_charge === undefined
          ? null
          : freight_charge,
        other_charges === "" || other_charges === undefined
          ? null
          : other_charges,
        totalCharges,
        pod_document_id || null
      ]
    );

    const [created] = await pool.execute(
      "SELECT * FROM bilties WHERE id = ?",
      [id]
    );

    return res.status(201).json({
      success: true,
      message: "Bilty created successfully",
      data: created[0]
    });
  } catch (error) {
    console.error("Create Bilty Error:", error);

    return res.status(500).json({
      success: false,
      message: "Bilty creation failed",
      error: error.message
    });
  }
};

// GET ALL BILTIES
exports.getBilties = async (req, res) => {
  try {
    const { status, company_id, search } = req.query;

    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bilty status"
      });
    }

    let sql = `
      SELECT
        b.*,
        c.company_name,
        pl.location_name AS pickup_location_name,
        pl.city AS pickup_city,
        dl.location_name AS destination_location_name,
        dl.city AS destination_city
      FROM bilties b
      LEFT JOIN companies c ON b.company_id = c.id
      LEFT JOIN locations pl ON b.pickup_location_id = pl.id
      LEFT JOIN locations dl ON b.destination_location_id = dl.id
      WHERE 1 = 1
    `;

    const params = [];

    if (!isAdmin(req)) {
      sql += " AND c.owner_user_id = ?";
      params.push(getUserId(req));
    }

    if (company_id) {
      sql += " AND b.company_id = ?";
      params.push(company_id);
    }

    if (status) {
      sql += " AND b.status = ?";
      params.push(status);
    }

    if (search) {
      sql += " AND (b.bilty_number LIKE ? OR b.consignor_name LIKE ? OR b.consignee_name LIKE ?)";
      const searchValue = `%${search}%`;
      params.push(searchValue, searchValue, searchValue);
    }

    sql += " ORDER BY b.created_at DESC";

    const [rows] = await pool.execute(sql, params);

    return res.status(200).json({
      success: true,
      count: rows.length,
      data: rows
    });
  } catch (error) {
    console.error("Get Bilties Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch bilties",
      error: error.message
    });
  }
};

// GET BILTY BY ID
exports.getBiltyById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT
        b.*,
        c.company_name,
        pl.location_name AS pickup_location_name,
        pl.city AS pickup_city,
        dl.location_name AS destination_location_name,
        dl.city AS destination_city
      FROM bilties b
      LEFT JOIN companies c ON b.company_id = c.id
      LEFT JOIN locations pl ON b.pickup_location_id = pl.id
      LEFT JOIN locations dl ON b.destination_location_id = dl.id
      WHERE b.id = ?`,
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Bilty not found"
      });
    }

    if (
      !isAdmin(req) &&
      rows[0].company_id &&
      !(await getBiltyAccess(req, rows[0].company_id))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this bilty"
      });
    }

    return res.status(200).json({
      success: true,
      data: rows[0]
    });
  } catch (error) {
    console.error("Get Bilty Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch bilty",
      error: error.message
    });
  }
};

// UPDATE DRAFT BILTY
exports.updateBilty = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      "SELECT * FROM bilties WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Bilty not found"
      });
    }

    const bilty = rows[0];

    if (
      !isAdmin(req) &&
      !(await getBiltyAccess(req, bilty.company_id))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update this bilty"
      });
    }

    if (bilty.status !== "DRAFT") {
      return res.status(400).json({
        success: false,
        message: "Only DRAFT bilty can be updated"
      });
    }

    const allowedFields = [
      "consignor_name",
      "consignee_name",
      "pickup_location_id",
      "destination_location_id",
      "vehicle_id",
      "driver_id",
      "goods_type",
      "packages",
      "weight",
      "weight_unit",
      "declared_value",
      "freight_charge",
      "other_charges",
      "pod_document_id"
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] = req.body[field] === "" ? null : req.body[field];
      }
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided for update"
      });
    }

    const companyId = bilty.company_id;

    const pickupId = updates.pickup_location_id ?? bilty.pickup_location_id;
    const destinationId =
      updates.destination_location_id ?? bilty.destination_location_id;

    if (pickupId === destinationId) {
      return res.status(400).json({
        success: false,
        message: "Pickup and destination locations cannot be same"
      });
    }

    if (updates.pickup_location_id &&
        !(await validateLocation(updates.pickup_location_id))) {
      return res.status(404).json({
        success: false,
        message: "Pickup location not found"
      });
    }

    if (updates.destination_location_id &&
        !(await validateLocation(updates.destination_location_id))) {
      return res.status(404).json({
        success: false,
        message: "Destination location not found"
      });
    }

    const vehicleId = updates.vehicle_id ?? bilty.vehicle_id;
    const driverId = updates.driver_id ?? bilty.driver_id;

    if (!(await validateCompanyVehicle(vehicleId, companyId))) {
      return res.status(400).json({
        success: false,
        message: "Vehicle not found in this company"
      });
    }

    if (!(await validateCompanyDriver(driverId, companyId))) {
      return res.status(400).json({
        success: false,
        message: "Driver not found in this company"
      });
    }

    if (
      updates.weight_unit &&
      !allowedWeightUnits.includes(updates.weight_unit)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid weight_unit"
      });
    }

    for (const field of [
      "packages",
      "weight",
      "declared_value",
      "freight_charge",
      "other_charges"
    ]) {
      if (field in updates && !isValidNumber(updates[field])) {
        return res.status(400).json({
          success: false,
          message: `${field} must be a valid non-negative number`
        });
      }
    }

    if (
      "packages" in updates &&
      updates.packages !== null &&
      !Number.isInteger(Number(updates.packages))
    ) {
      return res.status(400).json({
        success: false,
        message: "packages must be an integer"
      });
    }

    const freightCharge = Number(
      updates.freight_charge ?? bilty.freight_charge ?? 0
    );
    const otherCharges = Number(
      updates.other_charges ?? bilty.other_charges ?? 0
    );

    updates.total_charges = freightCharge + otherCharges;

    const fields = Object.keys(updates);
    const setClause = fields.map((field) => `${field} = ?`).join(", ");
    const values = fields.map((field) => updates[field]);

    await pool.execute(
      `UPDATE bilties SET ${setClause} WHERE id = ?`,
      [...values, id]
    );

    const [updated] = await pool.execute(
      "SELECT * FROM bilties WHERE id = ?",
      [id]
    );

    return res.status(200).json({
      success: true,
      message: "Bilty updated successfully",
      data: updated[0]
    });
  } catch (error) {
    console.error("Update Bilty Error:", error);

    return res.status(500).json({
      success: false,
      message: "Bilty update failed",
      error: error.message
    });
  }
};

// UPDATE BILTY STATUS
exports.updateBiltyStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, pod_document_id } = req.body;

    if (!status || !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${allowedStatuses.join(", ")}`
      });
    }

    const [rows] = await pool.execute(
      "SELECT * FROM bilties WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Bilty not found"
      });
    }

    const bilty = rows[0];

    if (
      !isAdmin(req) &&
      !(await getBiltyAccess(req, bilty.company_id))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update this bilty"
      });
    }

    const transitions = {
      DRAFT: ["ASSIGNED", "CANCELLED"],
      ASSIGNED: ["IN_TRANSIT", "CANCELLED"],
      IN_TRANSIT: ["DELIVERED"],
      DELIVERED: ["CLOSED"],
      CLOSED: [],
      CANCELLED: []
    };

    if (!transitions[bilty.status].includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change status from ${bilty.status} to ${status}`
      });
    }

    if (status === "DELIVERED" && !pod_document_id && !bilty.pod_document_id) {
      return res.status(400).json({
        success: false,
        message: "pod_document_id is required to mark bilty as DELIVERED"
      });
    }

    let sql = "UPDATE bilties SET status = ?";
    const params = [status];

    if (status === "DELIVERED") {
      sql += ", delivered_at = CURRENT_TIMESTAMP";
    }

    if (status === "CLOSED") {
      sql += ", closed_at = CURRENT_TIMESTAMP";
    }

    if (pod_document_id) {
      sql += ", pod_document_id = ?";
      params.push(pod_document_id);
    }

    sql += " WHERE id = ?";
    params.push(id);

    await pool.execute(sql, params);

    const [updated] = await pool.execute(
      "SELECT * FROM bilties WHERE id = ?",
      [id]
    );

    return res.status(200).json({
      success: true,
      message: "Bilty status updated successfully",
      data: updated[0]
    });
  } catch (error) {
    console.error("Update Bilty Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Bilty status update failed",
      error: error.message
    });
  }
};

// DELETE DRAFT BILTY
exports.deleteBilty = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      "SELECT * FROM bilties WHERE id = ?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Bilty not found"
      });
    }

    const bilty = rows[0];

    if (
      !isAdmin(req) &&
      !(await getBiltyAccess(req, bilty.company_id))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to delete this bilty"
      });
    }

    if (bilty.status !== "DRAFT") {
      return res.status(400).json({
        success: false,
        message: "Only DRAFT bilty can be deleted"
      });
    }

    await pool.execute("DELETE FROM bilties WHERE id = ?", [id]);

    return res.status(200).json({
      success: true,
      message: "Bilty deleted successfully"
    });
  } catch (error) {
    console.error("Delete Bilty Error:", error);

    if (error.code === "ER_ROW_IS_REFERENCED_2") {
      return res.status(409).json({
        success: false,
        message: "This bilty is linked with another record and cannot be deleted"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Bilty deletion failed",
      error: error.message
    });
  }
};