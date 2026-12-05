const router = require("express").Router();
const { trending, popular, details } = require("../controllers/tmdbController");
const tmdb = require("../services/tmdbService");

router.get("/test", async (req, res) => res.json(await tmdb.testConnection()));

// Proxy d'images : /api/tmdb/img/w342/xxxx.jpg
router.get("/img/:size/:file", async (req, res) => {
    const { size, file } = req.params;
    if (!/^(w185|w342|w500|w780|w1280|original)$/.test(size) || !/^[\w-]+\.(jpg|png)$/.test(file)) return res.sendStatus(400);
    try {
        const img = await tmdb.fetchImage(size, file);
        res.set({ "Content-Type": img.type, "Cache-Control": "public, max-age=604800" }).send(img.data);
    } catch { res.sendStatus(502); }
});

router.get("/trending", trending);
router.get("/popular", popular);
router.get("/movie/:tmdbId", details);

module.exports = router;
