const fs = require("fs");
const path = require("path");
const { parse } = require("csv-parse/sync");

const DATA_DIR = path.join(__dirname, "../../data");

// Lit un CSV MovieLens (ex: "movies.csv") depuis le dossier /data
function readCsv(name) {
    const file = path.join(DATA_DIR, name);
    if (!fs.existsSync(file)) {
        console.error(`✖ Fichier manquant : data/${name}\n  Copiez les 4 CSV de MovieLens Latest Small dans le dossier data/`);
        process.exit(1);
    }
    return parse(fs.readFileSync(file, "utf8"), { columns: true, skip_empty_lines: true, bom: true });
}

const chunk = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, i * size + size));

// "Adventure|Animation" -> ["Adventure","Animation"]
const parseGenres = (s) => (!s || s === "(no genres listed)" ? [] : s.split("|"));

module.exports = { readCsv, chunk, parseGenres };
