const Movie = require("../models/Movie");
const tmdb = require("../services/tmdbService");
const { parseTitle } = require("../services/movieService");
const { detailsToExtra } = require("./movieController");

// Films TMDB (tendances / populaires) rattachés au dataset MovieLens quand c'est possible
async function mapTmdbList(results) {
    const local = await Movie.find({ tmdbId: { $in: results.map(r => r.id) } }).lean();
    const byTmdb = new Map(local.map(m => [m.tmdbId, m]));

    return results.map(r => {
        const l = byTmdb.get(r.id);
        return {
            movieId: l ? l.movieId : null,          // null = absent du dataset (non notable)
            tmdbId: r.id,
            title: r.title,
            year: r.release_date ? Number(r.release_date.slice(0, 4)) : null,
            genres: l ? l.genres : [],
            overview: r.overview,
            posterUrl: tmdb.image(r.poster_path, "w342"),
            backdropUrl: tmdb.image(r.backdrop_path, "w1280"),
            tmdbRating: Number((r.vote_average || 0).toFixed(1)),
            avgRating: l && l.avgRating ? Number(l.avgRating.toFixed(2)) : null,
            ratingCount: l ? l.ratingCount : 0
        };
    });
}

const trending = async (req, res) => {
    const data = await tmdb.getTrending(Number(req.query.page) || 1);
    res.json({ success: true, movies: await mapTmdbList(data.results) });
};

const popular = async (req, res) => {
    const data = await tmdb.getPopularMovies(Number(req.query.page) || 1);
    res.json({ success: true, totalPages: data.total_pages, movies: await mapTmdbList(data.results) });
};

// Détails d'un film TMDB qui n'est pas dans MongoDB
const details = async (req, res) => {
    const d = await tmdb.getMovieDetails(Number(req.params.tmdbId));
    res.json({
        success: true,
        movie: {
            movieId: null,
            tmdbId: d.id,
            title: d.title,
            year: d.release_date ? Number(d.release_date.slice(0, 4)) : null,
            genres: (d.genres || []).map(g => g.name),
            posterUrl: tmdb.image(d.poster_path, "w342"),
            backdropUrl: tmdb.image(d.backdrop_path, "w1280"),
            tmdbRating: Number((d.vote_average || 0).toFixed(1)),
            avgRating: null,
            ratingCount: 0,
            tags: [],
            ...detailsToExtra(d),
            overview: d.overview
        }
    });
};

module.exports = { trending, popular, details };
