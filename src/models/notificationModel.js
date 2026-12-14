
const { pool } = require("../config/db");
const { randomUUID } = require("crypto");

// ==========================================
// CREATE NOTIFICATION
// ==========================================
async function createNotification({
    recipient_user_id,
    notification_type,
    title,
    message,
    reference_type = null,
    reference_id = null
}) {
    if (!recipient_user_id || !notification_type || !title || !message) {
        throw new Error("Required notification fields are missing");
    }

    const id = randomUUID();

    await pool.execute(
        `INSERT INTO notifications (
            id,
            recipient_user_id,
            notification_type,
            title,
            message,
            reference_type,
            reference_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            id,
            recipient_user_id,
            notification_type,
            title,
            message,
            reference_type,
            reference_id
        ]
    );

    require("../utils/push").sendPushToUser(recipient_user_id, {
        title, body: message,
        data: { type: notification_type, reference_type, reference_id }
    }).catch(() => {});

    return id;
}

// ==========================================
// GET ALL USER NOTIFICATIONS
// ==========================================
async function getUserNotifications({
    recipient_user_id,
    page = 1,
    limit = 10,
    is_read
}) {
    const offset = (page - 1) * limit;

    let where = "WHERE recipient_user_id = ?";
    const params = [recipient_user_id];

    if (is_read !== undefined && is_read !== "") {
        where += " AND is_read = ?";
        params.push(Number(is_read));
    }

    const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM notifications
         ${where}`,
        params
    );

    const [rows] = await pool.query(
        `SELECT *
         FROM notifications
         ${where}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, Number(limit), Number(offset)]
    );

    return {
        notifications: rows,
        total: countRows[0].total
    };
}

// ==========================================
// GET SINGLE NOTIFICATION
// ==========================================
async function getNotificationById(id, recipient_user_id) {
    const [rows] = await pool.execute(
        `SELECT *
         FROM notifications
         WHERE id = ? AND recipient_user_id = ?
         LIMIT 1`,
        [id, recipient_user_id]
    );

    return rows[0] || null;
}

// ==========================================
// MARK SINGLE NOTIFICATION AS READ
// ==========================================
async function markNotificationAsRead(id, recipient_user_id) {
    const [result] = await pool.execute(
        `UPDATE notifications
         SET is_read = 1,
             read_at = COALESCE(read_at, NOW())
         WHERE id = ? AND recipient_user_id = ?`,
        [id, recipient_user_id]
    );

    return result;
}

// ==========================================
// MARK ALL NOTIFICATIONS AS READ
// ==========================================
async function markAllNotificationsAsRead(recipient_user_id) {
    const [result] = await pool.execute(
        `UPDATE notifications
         SET is_read = 1,
             read_at = NOW()
         WHERE recipient_user_id = ?
           AND is_read = 0`,
        [recipient_user_id]
    );

    return result;
}

// ==========================================
// DELETE NOTIFICATION
// ==========================================
async function deleteNotification(id, recipient_user_id) {
    const [result] = await pool.execute(
        `DELETE FROM notifications
         WHERE id = ? AND recipient_user_id = ?`,
        [id, recipient_user_id]
    );

    return result;
}

// ==========================================
// EXPORT FUNCTIONS
// ==========================================
module.exports = {
    createNotification,
    getUserNotifications,
    getNotificationById,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification
};
