
const { pool } = require("../config/db");
const { randomUUID } = require("crypto");

exports.createLocation = async (data) => {
    const id = randomUUID();

    await pool.execute(
        `INSERT INTO locations (
            id, location_name, address_line1, address_line2,
            city, state, pincode, latitude, longitude
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            id,
            data.location_name || null,
            data.address_line1 || null,
            data.address_line2 || null,
            data.city,
            data.state,
            data.pincode || null,
            data.latitude ?? null,
            data.longitude ?? null
        ]
    );

    return this.getLocationById(id);
};

exports.getLocationById = async (id) => {
    const [rows] = await pool.execute(
        "SELECT * FROM locations WHERE id = ?",
        [id]
    );
    return rows[0] || null;
};

exports.getLocations = async ({
    search = "",
    city = "",
    state = "",
    page = 1,
    limit = 10
} = {}) => {
    const conditions = [];
    const params = [];

    if (search) {
        conditions.push(
            "(location_name LIKE ? OR city LIKE ? OR state LIKE ? OR pincode LIKE ?)"
        );
        const value = `%${search}%`;
        params.push(value, value, value, value);
    }

    if (city) {
        conditions.push("city LIKE ?");
        params.push(`%${city}%`);
    }

    if (state) {
        conditions.push("state LIKE ?");
        params.push(`%${state}%`);
    }

    const where = conditions.length
        ? `WHERE ${conditions.join(" AND ")}`
        : "";

    const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM locations ${where}`,
        params
    );

    const offset = (page - 1) * limit;

    const [rows] = await pool.execute(
        `SELECT * FROM locations
         ${where}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
    );

    return {
        total: countRows[0].total,
        page,
        limit,
        totalPages: Math.ceil(countRows[0].total / limit),
        data: rows
    };
};

exports.updateLocation = async (id, data) => {
    const fields = [
        "location_name",
        "address_line1",
        "address_line2",
        "city",
        "state",
        "pincode",
        "latitude",
        "longitude"
    ];

    const updates = [];
    const values = [];

    for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
            updates.push(`${field} = ?`);
            values.push(data[field] === "" ? null : data[field]);
        }
    }

    if (!updates.length) {
        return this.getLocationById(id);
    }

    values.push(id);

    await pool.execute(
        `UPDATE locations SET ${updates.join(", ")} WHERE id = ?`,
        values
    );

    return this.getLocationById(id);
};

exports.deleteLocation = async (id) => {
    const [freights] = await pool.execute(
        `SELECT COUNT(*) AS total FROM freights
         WHERE source_location_id = ? OR destination_location_id = ?`,
        [id, id]
    );

    const [bilties] = await pool.execute(
        `SELECT COUNT(*) AS total FROM bilties
         WHERE pickup_location_id = ? OR destination_location_id = ?`,
        [id, id]
    );

    if (Number(freights[0].total) > 0 || Number(bilties[0].total) > 0) {
        return {
            deleted: false,
            reason: "Location is already linked with freight or bilty records"
        };
    }

    const [result] = await pool.execute(
        "DELETE FROM locations WHERE id = ?",
        [id]
    );

    return {
        deleted: result.affectedRows > 0
    };
};
