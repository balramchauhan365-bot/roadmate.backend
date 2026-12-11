
const express = require("express");
const router = express.Router();

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const paymentController = require("../controllers/paymentController");

router.use(authenticateToken);

router.post(
    "/",
    authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"),
    paymentController.createPayment
);

router.get("/", paymentController.getPayments);

router.get("/:id", paymentController.getPaymentById);

module.exports = router;
