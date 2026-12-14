const express = require("express");
const router = express.Router();
const c = require("../controllers/vendorController");
const { authenticateToken, authorizeRoles } = require("../middleware/authMiddleware");

router.use(authenticateToken);
router.get("/", authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"), c.list);
router.post("/", authorizeRoles("ADMIN", "TRANSPORTER"), c.create);
router.patch("/:id", authorizeRoles("ADMIN", "TRANSPORTER"), c.update);
router.delete("/:id", authorizeRoles("ADMIN", "TRANSPORTER"), c.remove);

module.exports = router;
