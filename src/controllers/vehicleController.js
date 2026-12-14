const vehicleModel = require("../models/vehicleModel");
const { pool } = require("../config/db");
const { createAuditLog } = require("../models/auditModel");


/**
 * CREATE VEHICLE
 * POST /api/v1/vehicles
 */
async function createVehicle(req, res) {
    try {
        const {
            company_id,
            driver_id,
            vehicle_number,
            vehicle_type,
            capacity,
            capacity_unit,
            registration_number,
            registration_expiry,
            insurance_number,
            insurance_expiry,
            fitness_expiry,
            permit_expiry
        } = req.body;

        if (!company_id || !vehicle_number || !vehicle_type) {
            return res.status(400).json({
                success: false,
                message: "company_id, vehicle_number and vehicle_type are required"
            });
        }

        const allowedTypes = [
            "TRUCK",
            "TRAILER",
            "DUMPER",
            "TANKER",
            "CONTAINER",
            "OTHER"
        ];

        if (!allowedTypes.includes(vehicle_type)) {
            return res.status(400).json({
                success: false,
                message: "Invalid vehicle_type"
            });
        }

        // Company ownership
        if (req.user.role === "TRANSPORTER") {
            const ownsCompany = await vehicleModel.checkCompanyOwnership(
                company_id,
                req.user.id
            );

            if (!ownsCompany) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to add vehicle to this company"
                });
            }
        }

        // Check company exists
        const [companies] = await pool.query(
            `
            SELECT id, company_type, is_active
            FROM companies
            WHERE id = ?
            LIMIT 1
            `,
            [company_id]
        );

        if (companies.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Company not found"
            });
        }

        if (companies[0].is_active !== 1) {
            return res.status(400).json({
                success: false,
                message: "Company is inactive"
            });
        }

        // Vehicle number duplicate check
        const existingVehicle =
            await vehicleModel.getVehicleByNumber(vehicle_number);

        if (existingVehicle) {
            return res.status(409).json({
                success: false,
                message: "Vehicle number already exists"
            });
        }

        // Driver validation
        if (driver_id) {
            const driver = await vehicleModel.checkDriverExists(driver_id);

            if (!driver) {
                return res.status(404).json({
                    success: false,
                    message: "Driver not found"
                });
            }

            if (driver.company_id !== company_id) {
                return res.status(400).json({
                    success: false,
                    message: "Driver does not belong to this company"
                });
            }

            if (driver.is_active !== 1) {
                return res.status(400).json({
                    success: false,
                    message: "Driver is inactive"
                });
            }
        }

        const result = await vehicleModel.createVehicle({
            company_id,
            driver_id,
            vehicle_number,
            vehicle_type,
            capacity,
            capacity_unit,
            registration_number,
            registration_expiry,
            insurance_number,
            insurance_expiry,
            fitness_expiry,
            permit_expiry
        });

        const vehicle = await vehicleModel.getVehicleByNumber(vehicle_number);

        await createAuditLog({
            actor_user_id: req.user.id,
            action: "CREATE_VEHICLE",
            entity_type: "VEHICLE",
            entity_id: vehicle.id,
            old_values: null,
            new_values: vehicle,
            ip_address: req.ip,
            user_agent: req.headers["user-agent"]
        });

        return res.status(201).json({
            success: true,
            message: "Vehicle created successfully",
            vehicle
        });

    } catch (error) {
        console.error("Create vehicle error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create vehicle",
            error: error.message
        });
    }
}


/**
 * GET ALL VEHICLES
 * GET /api/v1/vehicles
 */
async function getAllVehicles(req, res) {
    try {
        const {
            search,
            vehicle_type,
            status,
            verification_status
        } = req.query;

        const vehicles = await vehicleModel.getAllVehicles({
            user: req.user,
            search,
            vehicle_type,
            status,
            verification_status
        });

        return res.json({
            success: true,
            count: vehicles.length,
            vehicles
        });

    } catch (error) {
        console.error("Get vehicles error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch vehicles",
            error: error.message
        });
    }
}


/**
 * GET VEHICLE BY ID
 * GET /api/v1/vehicles/:id
 */
async function getVehicleById(req, res) {
    try {
        const { id } = req.params;

        const vehicle = await vehicleModel.getVehicleById(id);

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: "Vehicle not found"
            });
        }

        // Transporter ownership
        if (req.user.role === "TRANSPORTER") {
            if (vehicle.owner_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to access this vehicle"
                });
            }
        }

        // Driver ownership
        if (req.user.role === "DRIVER") {
            if (vehicle.driver_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to access this vehicle"
                });
            }
        }

        return res.json({
            success: true,
            vehicle
        });

    } catch (error) {
        console.error("Get vehicle error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch vehicle",
            error: error.message
        });
    }
}


/**
 * UPDATE VEHICLE
 * PUT /api/v1/vehicles/:id
 */
async function updateVehicle(req, res) {
    try {
        const { id } = req.params;

        const vehicle = await vehicleModel.getVehicleById(id);

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: "Vehicle not found"
            });
        }

        // Transporter ownership
        if (req.user.role === "TRANSPORTER") {
            if (vehicle.owner_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to update this vehicle"
                });
            }
        }

        // Driver can update only own assigned vehicle
        if (req.user.role === "DRIVER") {
            if (vehicle.driver_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You can update only your assigned vehicle"
                });
            }
        }

        // Vehicle number duplicate check
        if (
            req.body.vehicle_number &&
            req.body.vehicle_number !== vehicle.vehicle_number
        ) {
            const existingVehicle =
                await vehicleModel.getVehicleByNumber(
                    req.body.vehicle_number
                );

            if (existingVehicle && existingVehicle.id !== id) {
                return res.status(409).json({
                    success: false,
                    message: "Vehicle number already exists"
                });
            }
        }

        // If driver_id is changing, validate it
        if (req.body.driver_id) {
            const driver = await vehicleModel.checkDriverExists(
                req.body.driver_id
            );

            if (!driver) {
                return res.status(404).json({
                    success: false,
                    message: "Driver not found"
                });
            }

            if (driver.company_id !== vehicle.company_id) {
                return res.status(400).json({
                    success: false,
                    message: "Driver does not belong to vehicle company"
                });
            }

            if (driver.is_active !== 1) {
                return res.status(400).json({
                    success: false,
                    message: "Driver is inactive"
                });
            }
        }

        const oldVehicle = { ...vehicle };

        const updated = await vehicleModel.updateVehicle(
            id,
            req.body
        );

        if (!updated) {
            return res.status(400).json({
                success: false,
                message: "No valid fields provided for update"
            });
        }

        const updatedVehicle =
            await vehicleModel.getVehicleById(id);

        await createAuditLog({
            actor_user_id: req.user.id,
            action: "UPDATE_VEHICLE",
            entity_type: "VEHICLE",
            entity_id: id,
            old_values: oldVehicle,
            new_values: updatedVehicle,
            ip_address: req.ip,
            user_agent: req.headers["user-agent"]
        });

        return res.json({
            success: true,
            message: "Vehicle updated successfully",
            vehicle: updatedVehicle
        });

    } catch (error) {
        console.error("Update vehicle error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update vehicle",
            error: error.message
        });
    }
}


/**
 * VERIFY VEHICLE
 * PATCH /api/v1/vehicles/:id/verify
 */
async function verifyVehicle(req, res) {
    try {
        const { id } = req.params;
        const { verification_status } = req.body;

        const allowedStatuses = [
            "PENDING",
            "VERIFIED",
            "REJECTED"
        ];

        if (!allowedStatuses.includes(verification_status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid verification_status"
            });
        }

        const vehicle = await vehicleModel.getVehicleById(id);

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: "Vehicle not found"
            });
        }

        const oldStatus = vehicle.verification_status;

        await vehicleModel.updateVerificationStatus(
            id,
            verification_status
        );

        const updatedVehicle =
            await vehicleModel.getVehicleById(id);

        await createAuditLog({
            actor_user_id: req.user.id,
            action: "VERIFY_VEHICLE",
            entity_type: "VEHICLE",
            entity_id: id,
            old_values: {
                verification_status: oldStatus
            },
            new_values: {
                verification_status
            },
            ip_address: req.ip,
            user_agent: req.headers["user-agent"]
        });

        return res.json({
            success: true,
            message: "Vehicle verification status updated",
            vehicle: updatedVehicle
        });

    } catch (error) {
        console.error("Verify vehicle error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update vehicle verification",
            error: error.message
        });
    }
}


/**
 * UPDATE VEHICLE STATUS
 * PATCH /api/v1/vehicles/:id/status
 */
async function updateStatus(req, res) {
    try {
        const { id } = req.params;
        const { status } = req.body;

        const allowedStatuses = [
            "ACTIVE_AVAILABLE",
            "ASSIGNED",
            "IN_TRIP",
            "MAINTENANCE",
            "BLOCKED"
        ];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid vehicle status"
            });
        }

        const vehicle = await vehicleModel.getVehicleById(id);

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: "Vehicle not found"
            });
        }

        // Transporter ownership
        if (req.user.role === "TRANSPORTER") {
            if (vehicle.owner_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to change this vehicle status"
                });
            }
        }

        // Do not allow blocked vehicle to be assigned/in-trip
        if (
            vehicle.status === "BLOCKED" &&
            ["ASSIGNED", "IN_TRIP"].includes(status)
        ) {
            return res.status(400).json({
                success: false,
                message: "Blocked vehicle cannot be assigned or put in trip"
            });
        }

        // Only verified vehicle can become available
        if (
            status === "ACTIVE_AVAILABLE" &&
            vehicle.verification_status !== "VERIFIED"
        ) {
            return res.status(400).json({
                success: false,
                message: "Vehicle must be VERIFIED before becoming ACTIVE_AVAILABLE"
            });
        }

        const oldStatus = vehicle.status;

        await vehicleModel.updateVehicleStatus(id, status);

        const updatedVehicle =
            await vehicleModel.getVehicleById(id);

        await createAuditLog({
            actor_user_id: req.user.id,
            action: "UPDATE_VEHICLE_STATUS",
            entity_type: "VEHICLE",
            entity_id: id,
            old_values: {
                status: oldStatus
            },
            new_values: {
                status
            },
            ip_address: req.ip,
            user_agent: req.headers["user-agent"]
        });

        return res.json({
            success: true,
            message: "Vehicle status updated successfully",
            vehicle: updatedVehicle
        });

    } catch (error) {
        console.error("Vehicle status error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update vehicle status",
            error: error.message
        });
    }
}


/**
 * UPDATE ACTIVE STATUS
 * PATCH /api/v1/vehicles/:id/active
 */
async function updateActiveStatus(req, res) {
    try {
        const { id } = req.params;
        const { is_active } = req.body;

        if (![0, 1, true, false].includes(is_active)) {
            return res.status(400).json({
                success: false,
                message: "is_active must be 0, 1, true or false"
            });
        }

        const vehicle = await vehicleModel.getVehicleById(id);

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: "Vehicle not found"
            });
        }

        if (req.user.role === "TRANSPORTER") {
            if (vehicle.owner_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to change this vehicle"
                });
            }
        }

        const oldStatus = vehicle.is_active;
        const newStatus = is_active ? 1 : 0;

        await vehicleModel.updateActiveStatus(
            id,
            newStatus
        );

        const updatedVehicle =
            await vehicleModel.getVehicleById(id);

        await createAuditLog({
            actor_user_id: req.user.id,
            action: "UPDATE_VEHICLE_ACTIVE_STATUS",
            entity_type: "VEHICLE",
            entity_id: id,
            old_values: {
                is_active: oldStatus
            },
            new_values: {
                is_active: newStatus
            },
            ip_address: req.ip,
            user_agent: req.headers["user-agent"]
        });

        return res.json({
            success: true,
            message: "Vehicle active status updated",
            vehicle: updatedVehicle
        });

    } catch (error) {
        console.error("Vehicle active status error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update vehicle active status",
            error: error.message
        });
    }
}


/**
 * DELETE VEHICLE
 * DELETE /api/v1/vehicles/:id
 */
async function deleteVehicle(req, res) {
    try {
        const { id } = req.params;

        const vehicle = await vehicleModel.getVehicleById(id);

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: "Vehicle not found"
            });
        }

        if (req.user.role === "TRANSPORTER") {
            if (vehicle.owner_user_id !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: "You do not have permission to delete this vehicle"
                });
            }
        }

        // Safety check
        if (
            vehicle.status === "ASSIGNED" ||
            vehicle.status === "IN_TRIP"
        ) {
            return res.status(400).json({
                success: false,
                message: "Assigned or in-trip vehicle cannot be deleted"
            });
        }

        await vehicleModel.deleteVehicle(id);

        await createAuditLog({
            actor_user_id: req.user.id,
            action: "DELETE_VEHICLE",
            entity_type: "VEHICLE",
            entity_id: id,
            old_values: vehicle,
            new_values: null,
            ip_address: req.ip,
            user_agent: req.headers["user-agent"]
        });

        return res.json({
            success: true,
            message: "Vehicle deleted successfully"
        });

    } catch (error) {
        console.error("Delete vehicle error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to delete vehicle",
            error: error.message
        });
    }
}


module.exports = {
    createVehicle,
    getAllVehicles,
    getVehicleById,
    updateVehicle,
    verifyVehicle,
    updateStatus,
    updateActiveStatus,
    deleteVehicle
};