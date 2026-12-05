const Rating = require("../models/Rating");
const Movie = require("../models/Movie");
const User = require("../models/User");
const { enrich, refreshMovieStats } = require("../services/movieService");

const validRating = (r) => typeof r === "number" && r >= 0.5 && r <= 5 && (r * 2) % 1 === 0;

// GET /api/ratings/users
const getUsers = async (req, res) => {
    let users = (await User.find().sort({ userId: 1 }).select("userId -_id").lean()).map(u => u.userId);
    if (!users.length) users = (await Rating.distinct("userId")).sort((a, b) => a - b);
    res.json({ success: true, users });
};

// POST /api/ratings/users  -> crée le prochain utilisateur (insertOne)
const createUser = async (req, res) => {
    const last = await User.findOne().sort({ userId: -1 }).lean();
    const userId = (last ? last.userId : 0) + 1;

    await User.create({ userId });

    res.status(201).json({ success: true, userId });
};

// GET /api/ratings/user/:userId
const getUserRatings = async (req, res) => {
    const userId = Number(req.params.userId);
    const ratings = await Rating.find({ userId }).sort({ timestamp: -1 }).lean();

    const docs = await Movie.find({ movieId: { $in: ratings.map(r => r.movieId) } }).lean();
    const byId = new Map((await enrich(docs)).map(m => [m.movieId, m]));

    res.json({
        success: true,
        total: ratings.length,
        ratings: ratings
            .filter(r => byId.has(r.movieId))
            .map(r => ({ movieId: r.movieId, rating: r.rating, timestamp: r.timestamp, movie: byId.get(r.movieId) }))
    });
};

// POST /api/ratings
const addRating = async (req, res) => {
    const userId = Number(req.body.userId);
    const movieId = Number(req.body.movieId);
    const rating = Number(req.body.rating);

    if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(movieId) || !validRating(rating)) {
        return res.status(400).json({ success: false, message: "Données invalides (note : 0,5 à 5 par pas de 0,5)" });
    }
    if (!(await Movie.exists({ movieId }))) {
        return res.status(404).json({ success: false, message: "Film introuvable" });
    }

    try {
        const timestamp = Math.floor(Date.now() / 1000);
        await User.updateOne({ userId }, { $setOnInsert: { userId, createdAt: new Date() } }, { upsert: true });
        const created = await Rating.create({ userId, movieId, rating, timestamp });

        await refreshMovieStats(movieId);

        res.status(201).json({ success: true, message: "Évaluation ajoutée", rating: created });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ success: false, message: "Ce film est déjà noté par cet utilisateur" });
        }
        throw error;
    }
};

// PUT /api/ratings/:userId/:movieId
const updateRating = async (req, res) => {
    const userId = Number(req.params.userId);
    const movieId = Number(req.params.movieId);
    const rating = Number(req.body.rating);

    if (!validRating(rating)) {
        return res.status(400).json({ success: false, message: "La note doit être comprise entre 0,5 et 5" });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const updated = await Rating.findOneAndUpdate(
        { userId, movieId },
        { $set: { rating, timestamp } },
        { new: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: "Évaluation introuvable" });

    await refreshMovieStats(movieId);

    res.json({ success: true, message: "Évaluation modifiée", rating: updated });
};

// DELETE /api/ratings/:userId/:movieId
const deleteRating = async (req, res) => {
    const userId = Number(req.params.userId);
    const movieId = Number(req.params.movieId);

    const deleted = await Rating.findOneAndDelete({ userId, movieId });
    if (!deleted) return res.status(404).json({ success: false, message: "Évaluation introuvable" });

    await refreshMovieStats(movieId);

    res.json({ success: true, message: "Évaluation supprimée" });
};

module.exports = { getUsers, createUser, getUserRatings, addRating, updateRating, deleteRating };
