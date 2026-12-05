// Usage : npm run stats  (recalcule moyenne + nombre de notes de chaque film)
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
const mongoose = require("mongoose");
const { computeMovieStats } = require("../services/bootstrap");

(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("✔ films mis à jour :", await computeMovieStats());
    await mongoose.disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
