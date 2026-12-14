
const Payment = require("../models/paymentModel");

const getUserId = (req) =>
    req.user?.id || req.user?.userId || req.user?.user_id;

const getRole = (req) =>
    String(req.user?.role || "").toUpperCase();

exports.createPayment = async (req, res) => {
    try {
        const userId = getUserId(req);
        const role = getRole(req);

        const {
            reference_type,
            reference_id,
            payer_company_id,
            payee_user_id,
            payee_company_id,
            amount,
            currency,
            payment_method,
            transaction_id,
            notes
        } = req.body;

        if (!reference_type || !reference_id || amount === undefined) {
            return res.status(400).json({
                success: false,
                message: "reference_type, reference_id and amount are required"
            });
        }

        if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
            return res.status(400).json({
                success: false,
                message: "Amount must be greater than zero"
            });
        }

        if (Number(amount) > 9999999999999.99) {
            return res.status(400).json({
                success: false,
                message: "Amount exceeds the allowed limit"
            });
        }

        if (!payee_user_id && !payee_company_id) {
            return res.status(400).json({
                success: false,
                message: "At least one payee user or company is required"
            });
        }

        if (payee_user_id &&
            !(await Payment.userExists(payee_user_id))) {
            return res.status(400).json({
                success: false,
                message: "Payee user not found"
            });
        }

        if (payee_company_id &&
            !(await Payment.companyExists(payee_company_id))) {
            return res.status(400).json({
                success: false,
                message: "Payee company not found"
            });
        }

        if (payer_company_id &&
            !(await Payment.companyExists(payer_company_id))) {
            return res.status(400).json({
                success: false,
                message: "Payer company not found"
            });
        }

        let verifiedPayerCompanyId = null;

        if (role === "ADMIN") {
            verifiedPayerCompanyId = payer_company_id || null;
        } else if (payer_company_id) {
            const companyIds = await Payment.getOwnedCompanyIds(userId);

            if (!companyIds.includes(payer_company_id)) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot create payment for this company"
                });
            }

            verifiedPayerCompanyId = payer_company_id;
        }

        const data = await Payment.createPayment({
            reference_type: String(reference_type).trim().toUpperCase(),
            reference_id,
            payer_user_id: role === "ADMIN" ? (req.body.payer_user_id || userId) : userId,
            payer_company_id: verifiedPayerCompanyId,
            payee_user_id: payee_user_id || null,
            payee_company_id: payee_company_id || null,
            amount: Number(amount).toFixed(2),
            currency: currency || "INR",
            payment_method: payment_method || null,
            transaction_id: transaction_id || null,
            notes: notes || null
        });

        return res.status(201).json({
            success: true,
            message: "Payment record created successfully",
            note: "Payment is PENDING. No actual money has been transferred.",
            data
        });
    } catch (error) {
        console.error("Create payment error:", error);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Transaction ID already exists"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Failed to create payment"
        });
    }
};

exports.getPayments = async (req, res) => {
    try {
        const userId = getUserId(req);
        const role = getRole(req);

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            100,
            Math.max(1, parseInt(req.query.limit, 10) || 10)
        );

        const conditions = [];
        const params = [];

        if (role !== "ADMIN") {
            const companyIds = await Payment.getOwnedCompanyIds(userId);

            const companyPlaceholders = companyIds.map(() => "?").join(",");

            if (companyIds.length) {
                conditions.push(
                    `(payer_user_id = ? OR payee_user_id = ? OR payer_company_id IN (${companyPlaceholders}) OR payee_company_id IN (${companyPlaceholders}))`
                );

                params.push(
                    userId,
                    userId,
                    ...companyIds,
                    ...companyIds
                );
            } else {
                conditions.push("(payer_user_id = ? OR payee_user_id = ?)");
                params.push(userId, userId);
            }
        }

        if (req.query.status) {
            const allowed = [
                "PENDING", "PROCESSING", "SUCCESS",
                "FAILED", "REFUNDED", "CANCELLED"
            ];

            const status = String(req.query.status).toUpperCase();

            if (!allowed.includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid payment status",
                    allowed_statuses: allowed
                });
            }

            conditions.push("status = ?");
            params.push(status);
        }

        if (req.query.reference_type) {
            conditions.push("reference_type = ?");
            params.push(String(req.query.reference_type).toUpperCase());
        }

        const result = await Payment.getPayments({
            conditions,
            params,
            page,
            limit
        });

        return res.json({
            success: true,
            message: "Payments fetched successfully",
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
        console.error("Get payments error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch payments"
        });
    }
};

exports.getPaymentById = async (req, res) => {
    try {
        const userId = getUserId(req);
        const role = getRole(req);

        const payment = await Payment.getPaymentById(req.params.id);

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found"
            });
        }

        if (role !== "ADMIN") {
            let allowed = (
                payment.payer_user_id === userId ||
                payment.payee_user_id === userId
            );

            if (!allowed) {
                const companyIds = await Payment.getOwnedCompanyIds(userId);

                allowed =
                    companyIds.includes(payment.payer_company_id) ||
                    companyIds.includes(payment.payee_company_id);
            }

            if (!allowed) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot access this payment"
                });
            }
        }

        return res.json({
            success: true,
            data: payment
        });
    } catch (error) {
        console.error("Get payment error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch payment"
        });
    }
};
