
const Location = require("../models/locationModel");

const validCoordinates = (latitude, longitude) => {
    if (latitude !== undefined && latitude !== null &&
        (Number(latitude) < -90 || Number(latitude) > 90)) {
        return false;
    }

    if (longitude !== undefined && longitude !== null &&
        (Number(longitude) < -180 || Number(longitude) > 180)) {
        return false;
    }

    return true;
};

exports.createLocation = async (req, res) => {
    try {
        const {
            location_name,
            address_line1,
            address_line2,
            city,
            state,
            pincode,
            latitude,
            longitude
        } = req.body;

        if (!city || !String(city).trim() ||
            !state || !String(state).trim()) {
            return res.status(400).json({
                success: false,
                message: "City and state are required"
            });
        }

        if (!validCoordinates(latitude, longitude)) {
            return res.status(400).json({
                success: false,
                message: "Invalid latitude or longitude"
            });
        }

        const data = await Location.createLocation({
            location_name,
            address_line1,
            address_line2,
            city: String(city).trim(),
            state: String(state).trim(),
            pincode,
            latitude,
            longitude
        });

        return res.status(201).json({
            success: true,
            message: "Location created successfully",
            data
        });
    } catch (error) {
        console.error("Create location error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to create location"
        });
    }
};

exports.getLocations = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            100,
            Math.max(1, parseInt(req.query.limit, 10) || 10)
        );

        const result = await Location.getLocations({
            search: req.query.search || "",
            city: req.query.city || "",
            state: req.query.state || "",
            page,
            limit
        });

        return res.json({
            success: true,
            message: "Locations fetched successfully",
            pagination: {
                total: result.total,
                page: result.page,
                limit: result.limit,
                totalPages: result.totalPages
            },
            count: result.data.length,
            data: result.data
        });
    } catch (error) {
        console.error("Get locations error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch locations"
        });
    }
};

exports.getLocationById = async (req, res) => {
    try {
        const location = await Location.getLocationById(req.params.id);

        if (!location) {
            return res.status(404).json({
                success: false,
                message: "Location not found"
            });
        }

        return res.json({
            success: true,
            data: location
        });
    } catch (error) {
        console.error("Get location error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to fetch location"
        });
    }
};

exports.updateLocation = async (req, res) => {
    try {
        const allowed = [
            "location_name",
            "address_line1",
            "address_line2",
            "city",
            "state",
            "pincode",
            "latitude",
            "longitude"
        ];

        const keys = Object.keys(req.body);
        const invalid = keys.filter(key => !allowed.includes(key));

        if (invalid.length) {
            return res.status(400).json({
                success: false,
                message: "Invalid fields supplied",
                invalid_fields: invalid
            });
        }

        if (req.body.city !== undefined && !String(req.body.city).trim()) {
            return res.status(400).json({
                success: false,
                message: "City cannot be empty"
            });
        }

        if (req.body.state !== undefined && !String(req.body.state).trim()) {
            return res.status(400).json({
                success: false,
                message: "State cannot be empty"
            });
        }

        if (!validCoordinates(req.body.latitude, req.body.longitude)) {
            return res.status(400).json({
                success: false,
                message: "Invalid latitude or longitude"
            });
        }

        const existing = await Location.getLocationById(req.params.id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Location not found"
            });
        }

        const data = await Location.updateLocation(req.params.id, req.body);

        return res.json({
            success: true,
            message: "Location updated successfully",
            data
        });
    } catch (error) {
        console.error("Update location error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to update location"
        });
    }
};

exports.deleteLocation = async (req, res) => {
    try {
        const existing = await Location.getLocationById(req.params.id);

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Location not found"
            });
        }

        const result = await Location.deleteLocation(req.params.id);

        if (!result.deleted) {
            return res.status(409).json({
                success: false,
                message: result.reason
            });
        }

        return res.json({
            success: true,
            message: "Location deleted successfully"
        });
    } catch (error) {
        console.error("Delete location error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to delete location"
        });
    }
};
