const mongoose = require("mongoose");
const Movie = require("../models/Movie");
const Rating = require("../models/Rating");
const User = require("../models/User");

// Calcule avgRating / ratingCount de chaque film depuis la collection ratings
async function computeMovieStats() {
    const stats = await Rating.aggregate([
        { $group: { _id: "$movieId", avg: { $avg: "$rating" }, count: { $sum: 1 } } }
    ]);
    if (!stats.length) return 0;
    await Movie.bulkWrite(stats.map(s => ({
        updateOne: { filter: { movieId: s._id }, update: { $set: { avgRating: s.avg, ratingCount: s.count } } }
    })), { ordered: false });
    return stats.length;
}

// Adapte automatiquement une base importée telle quelle (Compass / mongoimport / mongosh)
async function prepareDatabase() {
    const db = mongoose.connection.db;

    // 1) genres importés en texte "Action|Comedy" -> vrai tableau
    const fixed = await db.collection("movies").updateMany(
        { $expr: { $eq: [{ $type: "$genres" }, "string"] } },
        [{ $set: { genres: { $cond: [
            { $in: ["$genres", ["(no genres listed)", ""]] }, [], { $split: ["$genres", "|"] }
        ] } } }]
    );
    if (fixed.modifiedCount) console.log(`✔ genres convertis en tableau : ${fixed.modifiedCount} films`);

    // 2) collection users vide -> déduite des ratings
    if ((await User.estimatedDocumentCount()) === 0) {
        const ids = await Rating.distinct("userId");
        if (ids.length) {
            await User.insertMany(ids.sort((a, b) => a - b).map(userId => ({ userId, createdAt: new Date() })), { ordered: false });
            console.log(`✔ collection users créée : ${ids.length}`);
        }
    }

    // 3) statistiques par film (si jamais calculées)
    const hasStats = await Movie.exists({ ratingCount: { $gt: 0 } });
    if (!hasStats && (await Rating.estimatedDocumentCount()) > 0) {
        console.log("… calcul des statistiques des films (une seule fois)");
        console.log(`✔ statistiques calculées : ${await computeMovieStats()} films`);
    }

    // 3 bis) films déjà "cherchés" sur TMDB sans affiche -> un seul nouvel essai
    const retry = await db.collection("movies").updateMany(
        { tmdbFetched: true, tmdbRetry: { $exists: false }, $or: [{ posterPath: null }, { posterPath: { $exists: false } }] },
        { $set: { tmdbFetched: false, tmdbRetry: true } }
    );
    if (retry.modifiedCount) console.log(`✔ ${retry.modifiedCount} films sans affiche seront recherchés à nouveau sur TMDB`);

    // 4) index du cahier des charges
    await Promise.allSettled([Movie.syncIndexes(), Rating.syncIndexes(), User.syncIndexes()]);
}

module.exports = { prepareDatabase, computeMovieStats };
