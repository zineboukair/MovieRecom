const router = require("express").Router();
const { getMovies, getGenres, getMovieById } = require("../controllers/movieController");

router.get("/", getMovies);
router.get("/genres", getGenres);
router.get("/:id", getMovieById);

module.exports = router;
