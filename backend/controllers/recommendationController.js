const Rating = require("../models/Rating");
const Movie = require("../models/Movie");
const { enrich } = require("../services/movieService");

// ---------- Filtrage collaboratif avec des agrégations MongoDB ----------
// 1) utilisateurs qui ont aimé (>= 4) les mêmes films  2) films qu'ils ont aimés et que vous n'avez pas vus
async function recommendWithMongo(userId, ratedIds, likedIds) {
    const neighbours = await Rating.aggregate([
        { $match: { movieId: { $in: likedIds }, userId: { $ne: userId }, rating: { $gte: 4 } } },
        { $group: { _id: "$userId", common: { $sum: 1 } } },
        { $sort: { common: -1 } },
        { $limit: 50 }
    ]);
    if (!neighbours.length) return [];

    const rows = await Rating.aggregate([
        { $match: { userId: { $in: neighbours.map(n => n._id) }, movieId: { $nin: ratedIds }, rating: { $gte: 4 } } },
        { $group: { _id: "$movieId", supporters: { $sum: 1 }, avgRating: { $avg: "$rating" } } },
        { $sort: { supporters: -1, avgRating: -1 } },
        { $limit: 30 }
    ]);
    return rows.map(r => ({ movieId: r._id, supporters: r.supporters, score: r.supporters, avgRating: r.avgRating, mode: "graph" }));
}

// ---------- Démarrage à froid : films populaires ----------
async function popularFallback(ratedIds) {
    const docs = await Movie.find({ movieId: { $nin: ratedIds }, ratingCount: { $gte: 50 } })
        .sort({ avgRating: -1 }).limit(30).lean();
    return docs.map(d => ({ movieId: d.movieId, supporters: 0, score: 0, avgRating: d.avgRating, mode: "popular" }));
}

// GET /api/recommendations/:userId
const getRecommendations = async (req, res) => {
    const userId = Number(req.params.userId);
    const engineAsked = req.query.engine || "auto";

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({ success: false, message: "Identifiant utilisateur invalide." });
    }

    const userRatings = await Rating.find({ userId }).lean();
    const ratedIds = userRatings.map(r => r.movieId);
    const likedIds = userRatings.filter(r => r.rating >= 4).map(r => r.movieId);

    let engine = "mongodb";
    let candidates = [];

    if (likedIds.length) candidates = await recommendWithMongo(userId, ratedIds, likedIds);

    if (!candidates.length) {
        candidates = await popularFallback(ratedIds);
        engine = "popularity";
    }

    candidates = candidates.slice(0, 10);

    // Les métadonnées (titre, genres, affiche) viennent de MongoDB + TMDB
    const docs = await Movie.find({ movieId: { $in: candidates.map(c => c.movieId) } }).lean();
    const byId = new Map((await enrich(docs)).map(m => [m.movieId, m]));

    // Genres préférés de l'utilisateur (films notés >= 4)
    const likedDocs = await Movie.find({ movieId: { $in: likedIds } }).select("genres -_id").lean();
    const genreCount = {};
    likedDocs.forEach(d => d.genres.forEach(g => { genreCount[g] = (genreCount[g] || 0) + 1; }));

    const recommendations = candidates
        .filter(c => byId.has(c.movieId))
        .map(c => {
            const movie = byId.get(c.movieId);
            const reasons = [];

            if (c.mode === "graph") {
                reasons.push(`${c.supporters} utilisateur${c.supporters > 1 ? "s" : ""} aux goûts proches des vôtres ${c.supporters > 1 ? "ont" : "a"} noté ce film 4/5 ou plus`);
            } else {
                reasons.push("Film très bien noté par la communauté");
            }

            const shared = movie.genres.filter(g => genreCount[g]).sort((a, b) => genreCount[b] - genreCount[a]).slice(0, 3);
            if (shared.length) reasons.push(`Genres que vous appréciez : ${shared.join(", ")}`);
            if (movie.avgRating) reasons.push(`Note moyenne ${movie.avgRating}/5 (${movie.ratingCount} évaluations)`);

            return { ...movie, score: c.score, reasons };
        });

    res.json({ success: true, userId, engine, total: recommendations.length, recommendations });
};

module.exports = { getRecommendations };
