const driverModel = require("../models/driverModel");
const { pool } = require("../config/db");
const auditModel = require("../models/auditModel");


// =====================================================
// CREATE DRIVER
// =====================================================
async function createDriver(req, res) {

    try {

        let {
            user_id,
            mobile,
            company_id,
            license_number,
            license_expiry,
            date_of_birth,
            address,
            city,
            state,
            preferred_routes,
            preferred_regions
        } = req.body;


        
        // Allow adding a driver by mobile number
        if (!user_id && mobile) {
            const found = await require("../models/userModel").findDriverUserByMobile(String(mobile).trim());
            if (!found) {
                return res.status(404).json({
                    success: false,
                    message: "No driver account found with this mobile number. Ask the driver to register as DRIVER on Roadmate first."
                });
            }
            user_id = found.id;
        }

        // =================================================
        // REQUIRED FIELDS
        // =================================================
        if (
            !user_id ||
            !company_id ||
            !license_number
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "user_id, company_id and license_number are required"
            });
        }


        // =================================================
        // ROLE CHECK
        // =================================================
        if (
            req.user.role !== "ADMIN" &&
            req.user.role !== "TRANSPORTER"
        ) {

            return res.status(403).json({
                success: false,
                message:
                    "Only ADMIN or TRANSPORTER can create drivers"
            });
        }


        // =================================================
        // TRANSPORTER COMPANY OWNERSHIP
        // =================================================
        if (
            req.user.role === "TRANSPORTER"
        ) {

            const isOwner =
                await driverModel.checkCompanyOwnership(
                    company_id,
                    req.user.id
                );

            if (!isOwner) {

                return res.status(403).json({
                    success: false,
                    message:
                        "You cannot add driver to this company"
                });
            }
        }


        // =================================================
        // CHECK USER
        // =================================================
        const [users] =
            await pool.query(
                `
                SELECT
                    id,
                    role,
                    is_active

                FROM users

                WHERE id = ?

                LIMIT 1
                `,
                [
                    user_id
                ]
            );


        if (users.length === 0) {

            return res.status(404).json({
                success: false,
                message:
                    "User not found"
            });
        }


        const user = users[0];


        // =================================================
        // USER MUST BE DRIVER
        // =================================================
        if (
            user.role !== "DRIVER"
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Selected user must have DRIVER role"
            });
        }


        // =================================================
        // ACTIVE USER
        // =================================================
        if (!user.is_active) {

            return res.status(400).json({
                success: false,
                message:
                    "Driver user account is inactive"
            });
        }


        // =================================================
        // DUPLICATE DRIVER PROFILE
        // =================================================
        const existingDriver =
            await driverModel.getDriverByUserId(
                user_id
            );


        if (existingDriver) {

            return res.status(409).json({
                success: false,
                message:
                    "Driver profile already exists for this user",
                driver: existingDriver
            });
        }


        // =================================================
        // DUPLICATE LICENSE
        // =================================================
        const [licenseRows] =
            await pool.query(
                `
                SELECT id

                FROM drivers

                WHERE license_number = ?

                LIMIT 1
                `,
                [
                    license_number
                ]
            );


        if (licenseRows.length > 0) {

            return res.status(409).json({
                success: false,
                message:
                    "License number already exists"
            });
        }


        // =================================================
        // CREATE DRIVER
        // =================================================
        await driverModel.createDriver({

            user_id,

            company_id,

            license_number,

            license_expiry,

            date_of_birth,

            address,

            city,

            state,

            preferred_routes,

            preferred_regions

        });


        // =================================================
        // IMPORTANT:
        // UUID is generated by MySQL.
        // So DO NOT use insertId.
        // =================================================
        const createdDriver =
            await driverModel.getDriverByUserId(
                user_id
            );


        if (!createdDriver) {

            return res.status(500).json({
                success: false,
                message:
                    "Driver was created but could not be fetched"
            });
        }


        // =================================================
        // AUDIT LOG
        // =================================================
        await auditModel.createAuditLog({

            actor_user_id:
                req.user.id,

            action:
                "CREATE_DRIVER",

            entity_type:
                "DRIVER",

            entity_id:
                createdDriver.id,

            old_values:
                null,

            new_values:
                createdDriver,

            ip_address:
                req.ip,

            user_agent:
                req.get("user-agent")

        });


        return res.status(201).json({

            success: true,

            message:
                "Driver created successfully",

            driver:
                createdDriver

        });


    } catch (error) {

        console.error(
            "Create driver error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to create driver",

            error:
                error.message

        });
    }
}


// =====================================================
// GET ALL DRIVERS
// =====================================================
async function getAllDrivers(req, res) {

    try {

        const {
            search,
            verification_status,
            availability_status
        } = req.query;


        const drivers =
            await driverModel.getAllDrivers({

                user:
                    req.user,

                search,

                verification_status,

                availability_status

            });


        return res.status(200).json({

            success: true,

            count:
                drivers.length,

            drivers

        });


    } catch (error) {

        console.error(
            "Get drivers error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch drivers",

            error:
                error.message

        });
    }
}


// =====================================================
// GET DRIVER BY ID OR USER ID
// =====================================================
async function getDriverById(req, res) {

    try {

        const requestedId =
            req.params.id;


        // Driver ID OR User ID
        const driver =
            await driverModel.getDriverById(
                requestedId
            );


        if (!driver) {

            return res.status(404).json({

                success: false,

                message:
                    "Driver not found"

            });
        }


        // =================================================
        // TRANSPORTER OWNERSHIP
        // =================================================
        if (
            req.user.role === "TRANSPORTER"
        ) {

            const isOwner =
                await driverModel.checkDriverOwnership(

                    driver.id,

                    req.user.id

                );


            if (!isOwner) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You cannot access this driver"

                });
            }
        }


        // =================================================
        // DRIVER OWN PROFILE
        // =================================================
        if (
            req.user.role === "DRIVER"
        ) {

            if (
                driver.user_id !==
                req.user.id
            ) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You can only access your own driver profile"

                });
            }
        }


        return res.status(200).json({

            success: true,

            driver

        });


    } catch (error) {

        console.error(
            "Get driver error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch driver",

            error:
                error.message

        });
    }
}


// =====================================================
// GET MY DRIVER PROFILE
// =====================================================
async function getMyDriverProfile(req, res) {

    try {

        if (
            req.user.role !== "DRIVER"
        ) {

            return res.status(403).json({

                success: false,

                message:
                    "Only DRIVER can access this endpoint"

            });
        }


        const driver =
            await driverModel.getDriverByUserId(
                req.user.id
            );


        if (!driver) {

            return res.status(404).json({

                success: false,

                message:
                    "Your transporter has not added you as a driver yet. Give them your registered mobile number so they can add you from Drivers > Add driver."

            });
        }


        return res.status(200).json({

            success: true,

            driver

        });


    } catch (error) {

        console.error(
            "My driver profile error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch driver profile",

            error:
                error.message

        });
    }
}


// =====================================================
// UPDATE DRIVER
// =====================================================
async function updateDriver(req, res) {

    try {

        // =================================================
        // IMPORTANT:
        // URL can contain Driver ID OR User ID
        // =================================================
        const requestedId =
            req.params.id;


        // =================================================
        // FIND DRIVER
        // =================================================
        const existingDriver =
            await driverModel.getDriverById(
                requestedId
            );


        if (!existingDriver) {

            return res.status(404).json({

                success: false,

                message:
                    "Driver not found"

            });
        }


        // =================================================
        // TRANSPORTER OWNERSHIP
        // =================================================
        if (
            req.user.role === "TRANSPORTER"
        ) {

            const isOwner =
                await driverModel.checkDriverOwnership(

                    existingDriver.id,

                    req.user.id

                );


            if (!isOwner) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You cannot update this driver"

                });
            }
        }


        // =================================================
        // DRIVER OWN PROFILE
        // =================================================
        if (
            req.user.role === "DRIVER"
        ) {

            if (
                existingDriver.user_id !==
                req.user.id
            ) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You can only update your own profile"

                });
            }
        }


        // =================================================
        // ALLOWED UPDATE FIELDS
        // =================================================
        const allowedData = {

            license_number:
                req.body.license_number,

            license_expiry:
                req.body.license_expiry,

            date_of_birth:
                req.body.date_of_birth,

            address:
                req.body.address,

            city:
                req.body.city,

            state:
                req.body.state,

            preferred_routes:
                req.body.preferred_routes,

            preferred_regions:
                req.body.preferred_regions

        };


        // =================================================
        // REMOVE UNDEFINED
        // =================================================
        Object.keys(
            allowedData
        ).forEach((key) => {

            if (
                allowedData[key] ===
                undefined
            ) {

                delete allowedData[key];

            }

        });


        // =================================================
        // CHECK EMPTY BODY
        // =================================================
        if (
            Object.keys(
                allowedData
            ).length === 0
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "At least one field is required for update"

            });
        }


        // =================================================
        // LICENSE DUPLICATE CHECK
        // =================================================
        if (
            allowedData.license_number
        ) {

            const [licenseRows] =
                await pool.query(
                    `
                    SELECT id

                    FROM drivers

                    WHERE
                        license_number = ?
                        AND id != ?

                    LIMIT 1
                    `,
                    [

                        allowedData
                            .license_number,

                        existingDriver.id

                    ]
                );


            if (
                licenseRows.length > 0
            ) {

                return res.status(409).json({

                    success: false,

                    message:
                        "License number already exists"

                });
            }
        }


        // =================================================
        // UPDATE USING ACTUAL DRIVER ID
        // =================================================
        await driverModel.updateDriver(

            existingDriver.id,

            allowedData

        );


        // =================================================
        // FETCH UPDATED DRIVER
        // =================================================
        const updatedDriver =
            await driverModel.getDriverById(

                existingDriver.id

            );


        // =================================================
        // AUDIT LOG
        // =================================================
        await auditModel.createAuditLog({

            actor_user_id:
                req.user.id,

            action:
                "UPDATE_DRIVER",

            entity_type:
                "DRIVER",

            entity_id:
                existingDriver.id,

            old_values:
                existingDriver,

            new_values:
                updatedDriver,

            ip_address:
                req.ip,

            user_agent:
                req.get("user-agent")

        });


        return res.status(200).json({

            success: true,

            message:
                "Driver updated successfully",

            driver:
                updatedDriver

        });


    } catch (error) {

        console.error(
            "Update driver error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to update driver",

            error:
                error.message

        });
    }
}


// =====================================================
// UPDATE AVAILABILITY
// =====================================================
async function updateAvailability(req, res) {

    try {

        const requestedId =
            req.params.id;


        const {
            availability_status
        } = req.body;


        const allowedStatuses = [

            "OFFLINE",

            "AVAILABLE",

            "BUSY"

        ];


        if (
            !allowedStatuses.includes(
                availability_status
            )
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Invalid availability_status",

                allowed:
                    allowedStatuses

            });
        }


        // Driver ID OR User ID
        const driver =
            await driverModel.getDriverById(
                requestedId
            );


        if (!driver) {

            return res.status(404).json({

                success: false,

                message:
                    "Driver not found"

            });
        }


        // =================================================
        // DRIVER OWN PROFILE
        // =================================================
        if (
            req.user.role === "DRIVER"
        ) {

            if (
                driver.user_id !==
                req.user.id
            ) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You can only update your own availability"

                });
            }
        }


        // =================================================
        // TRANSPORTER OWNERSHIP
        // =================================================
        if (
            req.user.role === "TRANSPORTER"
        ) {

            const isOwner =
                await driverModel.checkDriverOwnership(

                    driver.id,

                    req.user.id

                );


            if (!isOwner) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You cannot update this driver's availability"

                });
            }
        }


        // =================================================
        // AVAILABLE CHECK
        // =================================================
        if (
            availability_status ===
            "AVAILABLE"
        ) {

            if (
                !driver.is_active ||
                driver.verification_status !==
                "VERIFIED"
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Driver must be active and verified before becoming AVAILABLE"

                });
            }
        }


        const oldStatus =
            driver.availability_status;


        await driverModel.updateAvailability(

            driver.id,

            availability_status

        );


        const updatedDriver =
            await driverModel.getDriverById(

                driver.id

            );


        await auditModel.createAuditLog({

            actor_user_id:
                req.user.id,

            action:
                "UPDATE_DRIVER_AVAILABILITY",

            entity_type:
                "DRIVER",

            entity_id:
                driver.id,

            old_values: {

                availability_status:
                    oldStatus

            },

            new_values: {

                availability_status

            },

            ip_address:
                req.ip,

            user_agent:
                req.get("user-agent")

        });


        return res.status(200).json({

            success: true,

            message:
                "Driver availability updated successfully",

            driver:
                updatedDriver

        });


    } catch (error) {

        console.error(
            "Availability error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to update availability",

            error:
                error.message

        });
    }
}


// =====================================================
// VERIFY DRIVER
// =====================================================
async function verifyDriver(req, res) {

    try {

        const requestedId =
            req.params.id;


        const {
            verification_status
        } = req.body;


        const allowedStatuses = [

            "PENDING",

            "VERIFIED",

            "REJECTED"

        ];


        if (
            !allowedStatuses.includes(
                verification_status
            )
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Invalid verification_status",

                allowed:
                    allowedStatuses

            });
        }


        const driver =
            await driverModel.getDriverById(
                requestedId
            );


        if (!driver) {

            return res.status(404).json({

                success: false,

                message:
                    "Driver not found"

            });
        }


        await driverModel.updateVerification(

            driver.id,

            verification_status

        );


        const updatedDriver =
            await driverModel.getDriverById(

                driver.id

            );


        await auditModel.createAuditLog({

            actor_user_id:
                req.user.id,

            action:
                "VERIFY_DRIVER",

            entity_type:
                "DRIVER",

            entity_id:
                driver.id,

            old_values: {

                verification_status:
                    driver.verification_status

            },

            new_values: {

                verification_status

            },

            ip_address:
                req.ip,

            user_agent:
                req.get("user-agent")

        });


        return res.status(200).json({

            success: true,

            message:
                "Driver verification updated successfully",

            driver:
                updatedDriver

        });


    } catch (error) {

        console.error(
            "Verify driver error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to verify driver",

            error:
                error.message

        });
    }
}


// =====================================================
// UPDATE ACTIVE STATUS
// =====================================================
async function updateActiveStatus(req, res) {

    try {

        const requestedId =
            req.params.id;


        const {
            is_active
        } = req.body;


        if (
            is_active !== true &&
            is_active !== false &&
            is_active !== 1 &&
            is_active !== 0
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "is_active must be true/false or 1/0"

            });
        }


        const driver =
            await driverModel.getDriverById(
                requestedId
            );


        if (!driver) {

            return res.status(404).json({

                success: false,

                message:
                    "Driver not found"

            });
        }


        // =================================================
        // TRANSPORTER OWNERSHIP
        // =================================================
        if (
            req.user.role === "TRANSPORTER"
        ) {

            const isOwner =
                await driverModel.checkDriverOwnership(

                    driver.id,

                    req.user.id

                );


            if (!isOwner) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You cannot update this driver"

                });
            }
        }


        const value =
            Boolean(is_active);


        await driverModel.updateActiveStatus(

            driver.id,

            value

        );


        const updatedDriver =
            await driverModel.getDriverById(

                driver.id

            );


        await auditModel.createAuditLog({

            actor_user_id:
                req.user.id,

            action:
                "UPDATE_DRIVER_ACTIVE_STATUS",

            entity_type:
                "DRIVER",

            entity_id:
                driver.id,

            old_values: {

                is_active:
                    driver.is_active

            },

            new_values: {

                is_active:
                    value

            },

            ip_address:
                req.ip,

            user_agent:
                req.get("user-agent")

        });


        return res.status(200).json({

            success: true,

            message:
                "Driver active status updated successfully",

            driver:
                updatedDriver

        });


    } catch (error) {

        console.error(
            "Active status error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to update driver status",

            error:
                error.message

        });
    }
}


// =====================================================
// DELETE DRIVER
// =====================================================
async function deleteDriver(req, res) {

    try {

        const requestedId =
            req.params.id;


        const driver =
            await driverModel.getDriverById(
                requestedId
            );


        if (!driver) {

            return res.status(404).json({

                success: false,

                message:
                    "Driver not found"

            });
        }


        // =================================================
        // TRANSPORTER OWNERSHIP
        // =================================================
        if (
            req.user.role === "TRANSPORTER"
        ) {

            const isOwner =
                await driverModel.checkDriverOwnership(

                    driver.id,

                    req.user.id

                );


            if (!isOwner) {

                return res.status(403).json({

                    success: false,

                    message:
                        "You cannot delete this driver"

                });
            }
        }


        await driverModel.deleteDriver(

            driver.id

        );


        await auditModel.createAuditLog({

            actor_user_id:
                req.user.id,

            action:
                "DELETE_DRIVER",

            entity_type:
                "DRIVER",

            entity_id:
                driver.id,

            old_values:
                driver,

            new_values:
                null,

            ip_address:
                req.ip,

            user_agent:
                req.get("user-agent")

        });


        return res.status(200).json({

            success: true,

            message:
                "Driver deleted successfully"

        });


    } catch (error) {

        console.error(
            "Delete driver error:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to delete driver",

            error:
                error.message

        });
    }
}


// =====================================================
// EXPORT
// =====================================================

// =====================================================
// LOOKUP DRIVER ACCOUNT BY MOBILE
// ADMIN + TRANSPORTER
// =====================================================
async function lookupDriverUser(req, res) {
    try {
        const mobile = String(req.query.mobile || "").trim();
        if (!mobile) {
            return res.status(400).json({ success: false, message: "mobile is required" });
        }
        const user = await require("../models/userModel").findDriverUserByMobile(mobile);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "No driver account with this mobile. The driver must register first."
            });
        }
        const existing = await driverModel.getDriverByUserId(user.id);
        return res.json({
            success: true,
            data: {
                user_id: user.id,
                first_name: user.first_name,
                last_name: user.last_name,
                mobile: user.mobile,
                is_active: !!user.is_active,
                has_profile: !!existing,
                company_name: existing ? existing.company_name : null
            }
        });
    } catch (error) {
        console.error("Lookup driver error:", error);
        return res.status(500).json({ success: false, message: "Lookup failed" });
    }
}

module.exports = {
    lookupDriverUser,

    createDriver,

    getAllDrivers,

    getDriverById,

    getMyDriverProfile,

    updateDriver,

    updateAvailability,

    verifyDriver,

    updateActiveStatus,

    deleteDriver

};