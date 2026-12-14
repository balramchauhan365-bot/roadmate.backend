
const notificationModel = require("../models/notificationModel");

// GET USER ID FROM AUTHENTICATED REQUEST
function getRecipientUserId(req) {
    return (
        req.user?.id ||
        req.user?.userId ||
        req.user?.user_id ||
        req.user?.sub ||
        null
    );
}

// ==========================================
// GET ALL NOTIFICATIONS
// ==========================================
async function getNotifications(req, res) {
    try {
        console.log("JWT USER DATA:", req.user);

        const recipient_user_id = getRecipientUserId(req);

        console.log("NOTIFICATION RECIPIENT ID:", recipient_user_id);

        if (!recipient_user_id) {
            return res.status(401).json({
                success: false,
                message: "User authentication required"
            });
        }

        const page = Math.max(parseInt(req.query.page) || 1, 1);

        const limit = Math.min(
            Math.max(parseInt(req.query.limit) || 10, 1),
            100
        );

        const result = await notificationModel.getUserNotifications({
            recipient_user_id,
            page,
            limit
        });

        return res.status(200).json({
            success: true,
            message: "Notifications fetched successfully",
            pagination: {
                total: result.total,
                page,
                limit,
                totalPages: Math.ceil(result.total / limit)
            },
            count: result.notifications.length,
            data: result.notifications
        });

    } catch (error) {
        console.error("Get notifications error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to fetch notifications"
        });
    }
}

// ==========================================
// MARK SINGLE NOTIFICATION AS READ
// ==========================================
async function markAsRead(req, res) {
    try {
        const recipient_user_id = getRecipientUserId(req);

        if (!recipient_user_id) {
            return res.status(401).json({
                success: false,
                message: "User authentication required"
            });
        }

        const notification = await notificationModel.getNotificationById(
            req.params.id,
            recipient_user_id
        );

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        await notificationModel.markNotificationAsRead(
            req.params.id,
            recipient_user_id
        );

        return res.status(200).json({
            success: true,
            message: "Notification marked as read"
        });

    } catch (error) {
        console.error("Mark notification as read error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to mark notification as read"
        });
    }
}

// ==========================================
// MARK ALL NOTIFICATIONS AS READ
// ==========================================
async function markAllAsRead(req, res) {
    try {
        const recipient_user_id = getRecipientUserId(req);

        if (!recipient_user_id) {
            return res.status(401).json({
                success: false,
                message: "User authentication required"
            });
        }

        const result =
            await notificationModel.markAllNotificationsAsRead(
                recipient_user_id
            );

        return res.status(200).json({
            success: true,
            message: "All notifications marked as read",
            updated_count: result.affectedRows
        });

    } catch (error) {
        console.error("Mark all notifications as read error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to mark all notifications as read"
        });
    }
}

// ==========================================
// DELETE NOTIFICATION
// ==========================================
async function deleteNotification(req, res) {
    try {
        const recipient_user_id = getRecipientUserId(req);

        if (!recipient_user_id) {
            return res.status(401).json({
                success: false,
                message: "User authentication required"
            });
        }

        const result = await notificationModel.deleteNotification(
            req.params.id,
            recipient_user_id
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Notification deleted successfully"
        });

    } catch (error) {
        console.error("Delete notification error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to delete notification"
        });
    }
}

// ==========================================
// EXPORT CONTROLLERS
// ==========================================
module.exports = {
    getNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification
};
