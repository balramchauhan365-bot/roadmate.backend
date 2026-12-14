const express = require("express");
const router = express.Router();

const biltyController = require("../controllers/biltyController");

const {
  authenticateToken,
  authorizeRoles
} = require("../middleware/authMiddleware");

router.use(authenticateToken);
router.use(authorizeRoles("ADMIN", "TRANSPORTER", "BROKER"));

router.post("/", biltyController.createBilty);
router.get("/", biltyController.getBilties);
router.get("/:id", biltyController.getBiltyById);
router.put("/:id", biltyController.updateBilty);
router.patch("/:id/status", biltyController.updateBiltyStatus);
router.delete("/:id", biltyController.deleteBilty);

module.exports = router;