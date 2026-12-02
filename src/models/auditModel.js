const { pool } = require("../config/db");

async function createAuditLog({
    actor_user_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values,
    ip_address,
    user_agent
}) {
    await pool.query(
        `
        INSERT INTO audit_logs
        (
            id,
            actor_user_id,
            action,
            entity_type,
            entity_id,
            old_values,
            new_values,
            ip_address,
            user_agent,
            created_at
        )
        VALUES
        (
            UUID(),
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            NOW()
        )
        `,
        [
            actor_user_id,
            action,
            entity_type,
            entity_id,
            old_values
                ? JSON.stringify(old_values)
                : null,
            new_values
                ? JSON.stringify(new_values)
                : null,
            ip_address || null,
            user_agent || null
        ]
    );
}


async function getAuditLogs(limit = 200) {
    const [rows] = await pool.query(
        `SELECT a.*, u.first_name AS actor_first_name, u.last_name AS actor_last_name
         FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
         ORDER BY a.created_at DESC LIMIT ?`,
        [limit]
    );
    return rows;
}

module.exports = {
    getAuditLogs,
    createAuditLog
};