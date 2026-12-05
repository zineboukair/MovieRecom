const mongoose = require("mongoose");

const ratingSchema = new mongoose.Schema({
    userId: { type: Number, required: true },
    movieId: { type: Number, required: true },
    rating: { type: Number, required: true, min: 0.5, max: 5 },
    timestamp: { type: Number, default: () => Math.floor(Date.now() / 1000) }
}, { collection: "ratings" });

// Index du cahier des charges
ratingSchema.index({ userId: 1, movieId: 1 }, { unique: true });
ratingSchema.index({ movieId: 1 });

module.exports = mongoose.model("Rating", ratingSchema);
