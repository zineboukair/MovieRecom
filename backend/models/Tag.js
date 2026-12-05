const mongoose = require("mongoose");

const tagSchema = new mongoose.Schema({
    userId: Number,
    movieId: { type: Number, index: true },
    tag: String,
    timestamp: Number
}, { collection: "tags" });

module.exports = mongoose.model("Tag", tagSchema);
