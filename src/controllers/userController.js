const userModel = require("../models/userModel");

// GET ALL USERS
async function getUsers(req, res) {
    try {
        const users = await userModel.getAllUsers();

        res.json({
            success: true,
            count: users.length,
            data: users
        });
    } catch (error) {
        console.error("Get users error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch users"
        });
    }
}

// GET USER BY ID
async function getUserById(req, res) {
    try {
        const { id } = req.params;

        const user = await userModel.findUserById(id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.json({
            success: true,
            data: user
        });
    } catch (error) {
        console.error("Get user error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch user"
        });
    }
}

// UPDATE USER
async function updateUser(req, res) {
    try {
        const { id } = req.params;

        const existingUser = await userModel.findUserById(id);

        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        const updatedUser = await userModel.updateUser(
            id,
            req.body
        );

        res.json({
            success: true,
            message: "User updated successfully",
            data: updatedUser
        });
    } catch (error) {
        console.error("Update user error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update user"
        });
    }
}

// UPDATE USER STATUS
async function updateUserStatus(req, res) {
    try {
        const { id } = req.params;
        const { isActive } = req.body;

        if (typeof isActive !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isActive must be true or false"
            });
        }

        const user = await userModel.findUserById(id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        const updatedUser = await userModel.updateUserStatus(
            id,
            isActive
        );

        res.json({
            success: true,
            message: "User status updated successfully",
            data: updatedUser
        });
    } catch (error) {
        console.error("Update user status error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update user status"
        });
    }
}

// DELETE USER
async function deleteUser(req, res) {
    try {
        const { id } = req.params;

        const user = await userModel.findUserById(id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        await userModel.deleteUser(id);

        res.json({
            success: true,
            message: "User deleted successfully"
        });
    } catch (error) {
        console.error("Delete user error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to delete user"
        });
    }
}

// MY PROFILE
async function getMyProfile(req, res) {
    try {
        const user = await userModel.findUserById(
            req.user.id
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.json({
            success: true,
            data: user
        });
    } catch (error) {
        console.error("Get profile error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to fetch profile"
        });
    }
}

// UPDATE MY PROFILE
async function updateMyProfile(req, res) {
    try {
        const updatedUser = await userModel.updateUser(
            req.user.id,
            req.body
        );

        res.json({
            success: true,
            message: "Profile updated successfully",
            data: updatedUser
        });
    } catch (error) {
        console.error("Update profile error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update profile"
        });
    }
}

module.exports = {
    getUsers,
    getUserById,
    updateUser,
    updateUserStatus,
    deleteUser,
    getMyProfile,
    updateMyProfile
};