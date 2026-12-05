const Movie = require("../models/Movie");
const Tag = require("../models/Tag");
const tmdb = require("../services/tmdbService");
const { enrich, toDTO } = require("../services/movieService");

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SORTS = {
    popular: { ratingCount: -1 },
    rating: { avgRating: -1, ratingCount: -1 },
    title: { title: 1 }
};

// GET /api/movies?search=&genre=&sort=&page=&limit=
const getMovies = async (req, res) => {
    const { search, genre, sort = "popular" } = req.query;
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 60);

    const filter = {};
    if (search) {
        // chaque mot doit apparaître dans le titre ("The Matrix" trouve "Matrix, The (1999)")
        const words = search.split(/\s+/).filter(Boolean);
        filter.$and = words.map(w => ({ title: { $regex: escapeRegex(w), $options: "i" } }));
    }
    if (genre) filter.genres = genre;
    if (sort === "rating") filter.ratingCount = { $gte: 10 };

    const [total, docs] = await Promise.all([
        Movie.countDocuments(filter),
        Movie.find(filter)
            .sort(SORTS[sort] || SORTS.popular)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean()
    ]);

    res.json({
        success: true,
        total,
        page,
        pages: Math.ceil(total / limit),
        movies: await enrich(docs)
    });
};

// GET /api/movies/genres
const getGenres = async (req, res) => {
    const genres = await Movie.aggregate([
        { $unwind: "$genres" },
        { $group: { _id: "$genres", count: { $sum: 1 } } },
        { $sort: { count: -1 } }
    ]);
    res.json({ success: true, genres: genres.map(g => ({ name: g._id, count: g.count })) });
};

// GET /api/movies/:id  (détails + bande-annonce + casting + tags)
const getMovieById = async (req, res) => {
    const doc = await Movie.findOne({ movieId: Number(req.params.id) }).lean();
    if (!doc) return res.status(404).json({ success: false, message: "Film introuvable" });

    const [movie] = await enrich([doc]);
    const extra = await tmdbExtra(doc.tmdbId);

    const tags = await Tag.aggregate([
        { $match: { movieId: doc.movieId } },
        { $group: { _id: { $toLower: "$tag" }, n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $limit: 8 }
    ]);

    res.json({ success: true, movie: { ...movie, ...extra, tags: tags.map(t => t._id) } });
};

// Données TMDB détaillées (tolérant aux pannes)
async function tmdbExtra(tmdbId) {
    if (!tmdbId) return {};
    try {
        const d = await tmdb.getMovieDetails(tmdbId);
        return detailsToExtra(d);
    } catch {
        return {};
    }
}

function detailsToExtra(d) {
    const videos = (d.videos?.results || []).filter(v => v.site === "YouTube");
    const trailer = videos.find(v => v.type === "Trailer") || videos[0];
    const director = (d.credits?.crew || []).find(c => c.job === "Director");

    return {
        overview: d.overview || undefined,
        runtime: d.runtime || null,
        tagline: d.tagline || "",
        trailerKey: trailer ? trailer.key : null,
        director: director ? director.name : null,
        cast: (d.credits?.cast || []).slice(0, 6).map(c => c.name)
    };
}

module.exports = { getMovies, getGenres, getMovieById, detailsToExtra };
