const Movie = require("../models/Movie");
const User = require("../models/User");
const Rating = require("../models/Rating");
const { enrich } = require("../services/movieService");

// GET /api/stats
const getStats = async (req, res) => {
    const [totalMovies, totalUsers, totalRatings, genres, top] = await Promise.all([
        Movie.countDocuments(),
        User.countDocuments(),
        Rating.countDocuments(),
        Movie.aggregate([
            { $unwind: "$genres" },
            { $group: { _id: "$genres", movies: { $sum: 1 }, ratings: { $sum: "$ratingCount" } } },
            { $sort: { ratings: -1 } },
            { $limit: 10 }
        ]),
        Movie.find({ ratingCount: { $gte: 20 } }).sort({ avgRating: -1, ratingCount: -1 }).limit(10).lean()
    ]);

    res.json({
        success: true,
        totalMovies,
        totalUsers,
        totalRatings,
        popularGenres: genres.map(g => ({ name: g._id, movies: g.movies, ratings: g.ratings })),
        topMovies: await enrich(top)
    });
};

module.exports = { getStats };
