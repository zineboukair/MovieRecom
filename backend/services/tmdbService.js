const BASE_URL = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";

// --- Limiteur de concurrence (évite de saturer TMDB) ---
const MAX_PARALLEL = 8;
let active = 0;
const queue = [];

function limit(task) {
    return new Promise((resolve, reject) => {
        const run = async () => {
            active++;
            try { resolve(await task()); }
            catch (e) { reject(e); }
            finally {
                active--;
                if (queue.length) queue.shift()();
            }
        };
        active < MAX_PARALLEL ? run() : queue.push(run);
    });
}

// --- Disjoncteur : si TMDB est injoignable, on arrête d'insister 60 s ---
let failures = 0;
let pausedUntil = 0;

async function tmdb(path, params = {}) {
    if (!process.env.TMDB_API_KEY) throw new Error("TMDB_API_KEY manquante dans .env");
    if (Date.now() < pausedUntil) throw new Error("TMDB temporairement indisponible");

    const url = new URL(BASE_URL + path);
    url.searchParams.set("api_key", process.env.TMDB_API_KEY);
    url.searchParams.set("language", "fr-FR");
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

    return limit(async () => {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
            if (!response.ok) {
                const err = new Error("Erreur TMDB : " + response.status);
                err.status = response.status;
                if (response.status !== 404) throw err; // 404 = film absent, pas une panne
                throw err;
            }
            failures = 0;
            return await response.json();
        } catch (error) {
            if (error.status !== 404) {
                logError(error);
                if (++failures >= 5) { pausedUntil = Date.now() + 60000; failures = 0; }
            }
            throw error;
        }
    });
}

// Les images passent par notre serveur (/api/tmdb/img/...) : le navigateur n'appelle jamais TMDB directement
let lastLog = 0;
function logError(e) {
    if (Date.now() - lastLog < 10000) return;
    lastLog = Date.now();
    console.warn("⚠ TMDB :", e.message, e.cause ? `(${e.cause.code || e.cause.message})` : "");
}

const image = (path, size) => (path ? `/api/tmdb/img/${size}${path}` : null);

async function fetchImage(size, file) {
    const r = await fetch(`${IMG}/${size}/${file}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error("Image TMDB : " + r.status);
    return { type: r.headers.get("content-type") || "image/jpeg", data: Buffer.from(await r.arrayBuffer()) };
}

// Diagnostic : GET /api/tmdb/test
async function testConnection() {
    try {
        const d = await tmdb("/movie/550");
        return { ok: true, sample: d.title };
    } catch (e) {
        return { ok: false, error: e.message, cause: e.cause ? (e.cause.code || e.cause.message) : null };
    }
}

const getTrending = (page = 1) => tmdb("/trending/movie/week", { page });
const getPopularMovies = (page = 1) => tmdb("/movie/popular", { page });
const getTopRatedMovies = (page = 1) => tmdb("/movie/top_rated", { page });
const searchMovies = (query, year) => tmdb("/search/movie", year ? { query, year } : { query });
const getMovieBasic = (tmdbId) => tmdb(`/movie/${tmdbId}`);

// Détails + bande-annonce + casting
const getMovieDetails = (tmdbId) =>
    tmdb(`/movie/${tmdbId}`, {
        append_to_response: "videos,credits",
        include_video_language: "fr,en,null"
    });

module.exports = {
    image,
    fetchImage,
    testConnection,
    getTrending,
    getPopularMovies,
    getTopRatedMovies,
    searchMovies,
    getMovieBasic,
    getMovieDetails
};
