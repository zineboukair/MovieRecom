// Usage : npm run import:mongo
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const mongoose = require("mongoose");
const Movie = require("../models/Movie");
const User = require("../models/User");
const Rating = require("../models/Rating");
const Tag = require("../models/Tag");
const { readCsv, chunk, parseGenres } = require("./readCsv");

(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("Connecté à", mongoose.connection.name);

    // Repartir d'une base propre (script rejouable)
    await Promise.all([Movie.deleteMany({}), User.deleteMany({}), Rating.deleteMany({}), Tag.deleteMany({})]);

    // --- movies.csv + links.csv ---
    const links = new Map(readCsv("links.csv").map(l => [Number(l.movieId), l]));
    const movies = readCsv("movies.csv").map(r => {
        const id = Number(r.movieId);
        const l = links.get(id) || {};
        return {
            movieId: id,
            title: r.title,
            genres: parseGenres(r.genres),            // split("|") -> tableau
            tmdbId: l.tmdbId ? Number(l.tmdbId) : undefined,
            imdbId: l.imdbId ? "tt" + String(l.imdbId).padStart(7, "0") : undefined
        };
    });
    for (const part of chunk(movies, 2000)) await Movie.insertMany(part, { ordered: false });
    console.log("✔ movies :", movies.length);

    // --- ratings.csv ---
    const ratings = readCsv("ratings.csv").map(r => ({
        userId: Number(r.userId), movieId: Number(r.movieId), rating: Number(r.rating), timestamp: Number(r.timestamp)
    }));
    for (const part of chunk(ratings, 20000)) await Rating.insertMany(part, { ordered: false });
    console.log("✔ ratings :", ratings.length);

    // --- users (déduits des évaluations) ---
    const userIds = [...new Set(ratings.map(r => r.userId))].sort((a, b) => a - b);
    await User.insertMany(userIds.map(userId => ({ userId, createdAt: new Date() })));
    console.log("✔ users :", userIds.length);

    // --- tags.csv ---
    const tags = readCsv("tags.csv").map(t => ({
        userId: Number(t.userId), movieId: Number(t.movieId), tag: t.tag, timestamp: Number(t.timestamp)
    }));
    for (const part of chunk(tags, 5000)) await Tag.insertMany(part, { ordered: false });
    console.log("✔ tags :", tags.length);

    // --- statistiques dénormalisées par film ---
    const stats = await Rating.aggregate([{ $group: { _id: "$movieId", avg: { $avg: "$rating" }, count: { $sum: 1 } } }]);
    await Movie.bulkWrite(stats.map(s => ({
        updateOne: { filter: { movieId: s._id }, update: { $set: { avgRating: s.avg, ratingCount: s.count } } }
    })));
    console.log("✔ statistiques calculées");

    // --- index du cahier des charges ---
    await Promise.all([Movie.syncIndexes(), User.syncIndexes(), Rating.syncIndexes(), Tag.syncIndexes()]);
    console.log("✔ index créés");

    await mongoose.disconnect();
    console.log("Terminé.");
})().catch(e => { console.error("✖", e.message); process.exit(1); });
