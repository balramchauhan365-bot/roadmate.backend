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

module.exports = {
    createAuditLog
};