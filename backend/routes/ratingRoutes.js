const router = require("express").Router();
const c = require("../controllers/ratingController");

router.get("/users", c.getUsers);
router.post("/users", c.createUser);
router.get("/user/:userId", c.getUserRatings);
router.post("/", c.addRating);
router.put("/:userId/:movieId", c.updateRating);
router.delete("/:userId/:movieId", c.deleteRating);

module.exports = router;
