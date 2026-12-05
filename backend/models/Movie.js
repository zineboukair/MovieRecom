const mongoose = require("mongoose");

const movieSchema = new mongoose.Schema({
    movieId: { type: Number, required: true, unique: true },
    title: { type: String, required: true },
    genres: [String],

    // links.csv
    tmdbId: Number,
    imdbId: String,

    // Cache TMDB (rempli automatiquement à la première consultation)
    posterPath: String,
    backdropPath: String,
    overview: String,
    tmdbRating: Number,
    tmdbFetched: { type: Boolean, default: false },

    // Statistiques dénormalisées (recalculées à chaque note)
    avgRating: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 }
}, { collection: "movies" });

movieSchema.index({ genres: 1 });
movieSchema.index({ ratingCount: -1 });
movieSchema.index({ tmdbId: 1 });

module.exports = mongoose.model("Movie", movieSchema);
