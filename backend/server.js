const path = require("path");
const dotenv = require("dotenv");

// 1) Charger .env AVANT tout le reste
dotenv.config({ path: path.join(__dirname, ".env"), quiet: true });

const express = require("express");
const cors = require("cors");

const connectMongo = require("./config/db");
const { prepareDatabase } = require("./services/bootstrap");

const app = express();

app.use(cors());
app.use(express.json());

// 2) API REST
app.use("/api/movies", require("./routes/movieRoutes"));
app.use("/api/ratings", require("./routes/ratingRoutes"));
app.use("/api/recommendations", require("./routes/recommendationRoutes"));
app.use("/api/stats", require("./routes/statsRoutes"));
app.use("/api/tmdb", require("./routes/tmdbRoutes"));

app.get("/api/health", (req, res) => {
    res.json({ success: true, mongodb: true, tmdb: Boolean(process.env.TMDB_API_KEY) });
});

app.use("/api", (req, res) => {
    res.status(404).json({ success: false, message: "Route API introuvable" });
});

// 3) Front-End statique
app.use(express.static(path.join(__dirname, "../frontend")));

// 4) Gestion d'erreurs globale
app.use((error, req, res, next) => {
    console.error(`[${req.method} ${req.originalUrl}]`, error.message);
    res.status(500).json({ success: false, message: error.message });
});

const PORT = process.env.PORT || 5000;

(async () => {
    try {
        await connectMongo();
    } catch (error) {
        console.error("✖ Connexion MongoDB impossible :", error.message);
        process.exit(1);
    }

    await prepareDatabase();

    app.listen(PORT, () => console.log(`🎬 MovieRecom : http://localhost:${PORT}`));
})();
