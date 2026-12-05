const Movie = require("../models/Movie");
const Rating = require("../models/Rating");
const tmdb = require("./tmdbService");

// "Matrix, The (1999)" -> { title: "The Matrix", year: 1999 }
function parseTitle(raw = "") {
    let title = raw;
    let year = null;

    const m = title.match(/\s*\((\d{4})\)\s*$/);
    if (m) { year = Number(m[1]); title = title.slice(0, m.index); }

    title = title.replace(/\s*\([^)]*\)\s*$/, ""); // titre alternatif entre parenthèses
    const art = title.match(/^(.*), (The|A|An)$/);
    if (art) title = `${art[2]} ${art[1]}`;

    return { title: title.trim(), year };
}

// Document Mongo -> objet envoyé au front
function toDTO(m) {
    const { title, year } = parseTitle(m.title);
    return {
        movieId: m.movieId,
        tmdbId: m.tmdbId || null,
        title,
        year,
        genres: m.genres || [],
        overview: m.overview || "",
        posterUrl: tmdb.image(m.posterPath, "w342"),
        backdropUrl: tmdb.image(m.backdropPath, "w1280"),
        tmdbRating: m.tmdbRating ? Number(m.tmdbRating.toFixed(1)) : null,
        avgRating: m.avgRating ? Number(m.avgRating.toFixed(2)) : null,
        ratingCount: m.ratingCount || 0
    };
}

// Sans links.csv : on retrouve le film sur TMDB à partir du titre + année
async function findOnTmdb(d) {
    const { title, year } = parseTitle(d.title);
    const pick = (res) => res.results.find(x => x.poster_path) || res.results[0];
    let r = pick(await tmdb.searchMovies(title, year));
    if ((!r || !r.poster_path) && year) r = pick(await tmdb.searchMovies(title)) || r;
    return r || null;
}

// Complète les films avec les données TMDB (affiche, synopsis...).
// Le résultat est sauvegardé dans MongoDB : un film n'est interrogé qu'une seule fois.
async function enrich(docs) {
    const todo = docs.filter(d => !d.tmdbFetched);
    const ops = [];

    await Promise.allSettled(todo.map(async (d) => {
        try {
            const t = d.tmdbId ? await tmdb.getMovieBasic(d.tmdbId) : await findOnTmdb(d);
            if (!t) {
                d.tmdbFetched = true;
                ops.push({ updateOne: { filter: { movieId: d.movieId }, update: { $set: { tmdbFetched: true } } } });
                return;
            }
            d.tmdbId = t.id;
            d.posterPath = t.poster_path;
            d.backdropPath = t.backdrop_path;
            d.overview = t.overview;
            d.tmdbRating = t.vote_average;
            d.tmdbFetched = true;
            ops.push({
                updateOne: {
                    filter: { movieId: d.movieId },
                    update: { $set: {
                        tmdbId: t.id, posterPath: t.poster_path, backdropPath: t.backdrop_path,
                        overview: t.overview, tmdbRating: t.vote_average, tmdbFetched: true
                    } }
                }
            });
        } catch (error) {
            if (error.status === 404) {
                ops.push({ updateOne: { filter: { movieId: d.movieId }, update: { $set: { tmdbFetched: true } } } });
            }
        }
    }));

    if (ops.length) await Movie.bulkWrite(ops, { ordered: false }).catch(() => {});
    return docs.map(toDTO);
}

// Recalcule moyenne + nombre de notes d'un film après ajout / modification / suppression
async function refreshMovieStats(movieId) {
    const [s] = await Rating.aggregate([
        { $match: { movieId } },
        { $group: { _id: "$movieId", avg: { $avg: "$rating" }, count: { $sum: 1 } } }
    ]);
    await Movie.updateOne(
        { movieId },
        { $set: { avgRating: s ? s.avg : 0, ratingCount: s ? s.count : 0 } }
    );
}

module.exports = { parseTitle, toDTO, enrich, refreshMovieStats };
