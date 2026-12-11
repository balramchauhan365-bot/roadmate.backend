const express = require("express");

const router = express.Router();

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const {
    getAuditLogs
} = require("../controllers/auditController");


router.get(
    "/",
    authenticateToken,
    authorizeRoles("ADMIN"),
    getAuditLogs
);


module.exports = router;