const companyModel = require("../models/companyModel");


// ==========================================
// CREATE COMPANY
// ==========================================
async function createCompany(req, res) {

    try {

        // JWT se user ID
        const userId = req.user.id;
        const role = req.user.role;


        // ==========================================
        // ROLE CHECK
        // ==========================================
        if (!["TRANSPORTER", "BROKER"].includes(role)) {

            return res.status(403).json({
                success: false,
                message:
                    "Only TRANSPORTER or BROKER can create a company"
            });
        }


        // ==========================================
        // REQUEST BODY
        // Actual DB columns ke according
        // ==========================================
        const {
            company_name,
            company_type,
            registration_number,
            gst_number,
            phone,
            email,
            address_line1,
            address_line2,
            city,
            state,
            pincode
        } = req.body;


        // ==========================================
        // REQUIRED FIELDS
        // ==========================================
        if (!company_name || !company_type) {

            return res.status(400).json({
                success: false,
                message:
                    "company_name and company_type are required"
            });
        }


        // ==========================================
        // COMPANY TYPE CHECK
        // ==========================================
        const allowedCompanyTypes = [
            "TRANSPORTER",
            "BROKER",
            "VENDOR"
        ];

        if (!allowedCompanyTypes.includes(company_type)) {

            return res.status(400).json({
                success: false,
                message:
                    "Invalid company_type. Allowed values: TRANSPORTER, BROKER, VENDOR"
            });
        }


        // ==========================================
        // CHECK EXISTING COMPANY
        // ==========================================
        const existingCompany =
            await companyModel.getCompanyByUserId(userId);


        if (existingCompany) {

            return res.status(409).json({
                success: false,
                message:
                    "Company already exists for this user",
                data: existingCompany
            });
        }


        // ==========================================
        // CHECK DUPLICATE COMPANY NAME
        // ==========================================
        const duplicateCompany =
            await companyModel.checkCompanyName(
                company_name
            );


        if (duplicateCompany) {

            return res.status(409).json({
                success: false,
                message:
                    "Company name already exists"
            });
        }


        // ==========================================
        // CREATE COMPANY
        // IMPORTANT:
        // owner_user_id = logged-in user's JWT ID
        // ==========================================
        const company =
            await companyModel.createCompany({

                owner_user_id: userId,

                company_name,
                company_type,

                registration_number:
                    registration_number || null,

                gst_number:
                    gst_number || null,

                phone:
                    phone || null,

                email:
                    email || null,

                address_line1:
                    address_line1 || null,

                address_line2:
                    address_line2 || null,

                city:
                    city || null,

                state:
                    state || null,

                pincode:
                    pincode || null
            });


        // ==========================================
        // RESPONSE
        // ==========================================
        return res.status(201).json({

            success: true,

            message:
                "Company created successfully",

            data: company

        });

    } catch (error) {

        console.error("=================================");
        console.error("CREATE COMPANY ERROR");
        console.error("=================================");
        console.error(error);

        if (error && error.code === "ER_DUP_ENTRY") {
            const msg = String(error.sqlMessage || error.message || "");
            const field = /registration/i.test(msg) ? "registration number"
                : /gst/i.test(msg) ? "GST number"
                : /name/i.test(msg) ? "company name"
                : "details";
            return res.status(409).json({
                success: false,
                message: `A company with this ${field} already exists. Please check the ${field} or leave it blank.`
            });
        }

        return res.status(500).json({

            success: false,

            message:
                "Failed to create company",

            error:
                error.message

        });
    }
}


// ==========================================
// GET MY COMPANY
// ==========================================
async function getMyCompany(req, res) {

    try {

        const company =
            await companyModel.getCompanyByUserId(
                req.user.id
            );


        if (!company) {

            return res.status(404).json({
                success: false,
                message: "Company not found"
            });
        }


        return res.json({

            success: true,

            data: company

        });

    } catch (error) {

        console.error(
            "GET MY COMPANY ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch company",

            error:
                error.message

        });
    }
}


// ==========================================
// GET COMPANY BY ID
// ==========================================
async function getCompany(req, res) {

    try {

        const company =
            await companyModel.getCompanyById(
                req.params.id
            );


        if (!company) {

            return res.status(404).json({
                success: false,
                message: "Company not found"
            });
        }


        // Privacy: only admin, the owner, a driver of this company, or a linked
        // transporter/broker (vendor relationship) may read a company profile.
        if (req.user.role !== "ADMIN" && company.owner_user_id !== req.user.id) {
            const { pool } = require("../config/db");
            let allowed = false;
            if (req.user.role === "DRIVER") {
                const [d] = await pool.query("SELECT id FROM drivers WHERE user_id = ? AND company_id = ? LIMIT 1", [req.user.id, company.id]);
                allowed = d.length > 0;
            } else {
                const [r] = await pool.query(
                    `SELECT vr.id FROM vendor_relationships vr
                     JOIN companies mine ON mine.owner_user_id = ?
                     WHERE (vr.transporter_company_id = mine.id AND vr.vendor_company_id = ?)
                        OR (vr.vendor_company_id = mine.id AND vr.transporter_company_id = ?)
                     LIMIT 1`, [req.user.id, company.id, company.id]);
                allowed = r.length > 0;
            }
            if (!allowed) {
                return res.status(403).json({ success: false, message: "You do not have access to this company" });
            }
        }

        return res.json({

            success: true,

            data: company

        });

    } catch (error) {

        console.error(
            "GET COMPANY ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch company",

            error:
                error.message

        });
    }
}


// ==========================================
// GET ALL COMPANIES
// ADMIN ONLY
// ==========================================
async function getAllCompanies(req, res) {

    try {

        const {
            search,
            company_type,
            verification_status,
            is_active
        } = req.query;


        const companies =
            await companyModel.getAllCompanies({

                search,
                company_type,
                verification_status,
                is_active

            });


        return res.json({

            success: true,

            count:
                companies.length,

            data:
                companies

        });

    } catch (error) {

        console.error(
            "GET COMPANIES ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to fetch companies",

            error:
                error.message

        });
    }
}


// ==========================================
// UPDATE COMPANY
// ==========================================
async function updateCompany(req, res) {

    try {

        const company =
            await companyModel.getCompanyById(
                req.params.id
            );


        if (!company) {

            return res.status(404).json({
                success: false,
                message: "Company not found"
            });
        }


        // ==========================================
        // OWNER CHECK
        // Actual DB column = owner_user_id
        // ==========================================
        if (
            req.user.role !== "ADMIN" &&
            company.owner_user_id !== req.user.id
        ) {

            return res.status(403).json({

                success: false,

                message:
                    "You cannot update this company"

            });
        }


        // ==========================================
        // DUPLICATE COMPANY NAME CHECK
        // ==========================================
        if (
            req.body.company_name &&
            req.body.company_name !==
            company.company_name
        ) {

            const duplicateCompany =
                await companyModel.checkCompanyName(
                    req.body.company_name,
                    req.params.id
                );


            if (duplicateCompany) {

                return res.status(409).json({

                    success: false,

                    message:
                        "Company name already exists"

                });
            }
        }


        // ==========================================
        // UPDATE
        // ==========================================
        const updated =
            await companyModel.updateCompany(

                req.params.id,

                req.body

            );


        return res.json({

            success: true,

            message:
                "Company updated successfully",

            data:
                updated

        });

    } catch (error) {

        console.error(
            "UPDATE COMPANY ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to update company",

            error:
                error.message

        });
    }
}


// ==========================================
// VERIFY COMPANY
// ADMIN ONLY
// ==========================================
async function verifyCompany(req, res) {

    try {

        const company =
            await companyModel.getCompanyById(
                req.params.id
            );


        if (!company) {

            return res.status(404).json({

                success: false,

                message:
                    "Company not found"

            });
        }


        const {
            verification_status
        } = req.body;


        // ==========================================
        // DEFAULT VERIFIED
        // ==========================================
        const finalStatus =
            verification_status || "VERIFIED";


        const allowedStatuses = [
            "PENDING",
            "VERIFIED",
            "REJECTED"
        ];


        if (
            !allowedStatuses.includes(
                finalStatus
            )
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Invalid verification_status"

            });
        }


        // ==========================================
        // UPDATE
        // Actual model function
        // ==========================================
        const updated =
            await companyModel.updateVerificationStatus(

                req.params.id,

                finalStatus

            );


        return res.json({

            success: true,

            message:
                `Company ${finalStatus.toLowerCase()} successfully`,

            data:
                updated

        });

    } catch (error) {

        console.error(
            "VERIFY COMPANY ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to verify company",

            error:
                error.message

        });
    }
}


// ==========================================
// COMPANY ACTIVE / INACTIVE
// ADMIN ONLY
// ==========================================
async function updateCompanyStatus(req, res) {

    try {

        const company =
            await companyModel.getCompanyById(
                req.params.id
            );


        if (!company) {

            return res.status(404).json({

                success: false,

                message:
                    "Company not found"

            });
        }


        // ==========================================
        // Actual DB uses is_active
        // ==========================================
        const {
            is_active
        } = req.body;


        if (
            is_active !== 0 &&
            is_active !== 1
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "is_active must be 0 or 1"

            });
        }


        const updated =
            await companyModel.updateActiveStatus(

                req.params.id,

                is_active

            );


        return res.json({

            success: true,

            message:
                is_active === 1
                    ? "Company activated successfully"
                    : "Company deactivated successfully",

            data:
                updated

        });

    } catch (error) {

        console.error(
            "COMPANY STATUS ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Failed to update company status",

            error:
                error.message

        });
    }
}


// ==========================================
// EXPORT
// ==========================================
module.exports = {

    createCompany,

    getMyCompany,

    getCompany,

    getAllCompanies,

    updateCompany,

    verifyCompany,

    updateCompanyStatus

};