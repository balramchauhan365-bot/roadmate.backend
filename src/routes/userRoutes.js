const express = require("express");

const {
    getUsers,
    getUserById,
    updateUser,
    updateUserStatus,
    deleteUser,
    getMyProfile,
    updateMyProfile
} = require("../controllers/userController");

const {
    authenticateToken,
    authorizeRoles
} = require("../middleware/authMiddleware");

const router = express.Router();

// Logged-in user's profile
router.get(
    "/me/profile",
    authenticateToken,
    getMyProfile
);

router.put(
    "/me/profile",
    authenticateToken,
    updateMyProfile
);

// Admin user management
router.get(
    "/",
    authenticateToken,
    authorizeRoles("ADMIN"),
    getUsers
);

router.get(
    "/:id",
    authenticateToken,
    authorizeRoles("ADMIN"),
    getUserById
);

router.put(
    "/:id",
    authenticateToken,
    authorizeRoles("ADMIN"),
    updateUser
);

router.patch(
    "/:id/status",
    authenticateToken,
    authorizeRoles("ADMIN"),
    updateUserStatus
);

router.delete(
    "/:id",
    authenticateToken,
    authorizeRoles("ADMIN"),
    deleteUser
);

module.exports = router;