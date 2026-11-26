const auditModel = require("../models/auditModel");


// ==========================================
// GET AUDIT LOGS
// ADMIN ONLY
// ==========================================
async function getAuditLogs(req, res) {

    try {

        const logs = await auditModel.getAuditLogs();

        res.json({
            success: true,
            count: logs.length,
            data: logs
        });

    } catch (error) {

        console.error("GET AUDIT LOGS ERROR:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch audit logs",
            error: error.message
        });
    }
}


module.exports = {
    getAuditLogs
};