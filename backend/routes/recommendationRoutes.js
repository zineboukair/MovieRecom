const router = require("express").Router();
const { getRecommendations } = require("../controllers/recommendationController");

router.get("/:userId", getRecommendations);

module.exports = router;
