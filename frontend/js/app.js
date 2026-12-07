/* =========================================================
   MovieRecom — Front-End (HTML / CSS / JavaScript pur)
   Le navigateur ne parle qu'à l'API Express (/api/...).
   ========================================================= */

// ===== NOM DU SITE : changez-le ici, il est mis à jour partout (menu, footer, onglet) =====
const SITE_NAME = "MOVIERECOM";

const $ = (sel, root = document) => root.querySelector(sel);
const app = $("#app");
document.querySelectorAll(".site-name").forEach(el => (el.textContent = SITE_NAME));
document.title = SITE_NAME + " | Films, notes & recommandations";
$("#year").textContent = new Date().getFullYear();

const state = {
    userId: Number(localStorage.getItem("userId")) || null,
    users: [],
    ratings: new Map(),     // movieId -> note de l'utilisateur courant
    genres: []
};

const HOME_GENRES = ["Action", "Comedy", "Drama", "Sci-Fi", "Animation", "Thriller", "Romance", "Horror", "Adventure", "Crime"];

/* ---------- utilitaires ---------- */
const esc = (s = "") => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const debounce = (fn, ms = 350) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

async function api(url, options = {}) {
    const res = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        ...options,
        body: options.body ? JSON.stringify(options.body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
        const err = new Error(data.message || "Erreur serveur");
        err.status = res.status;
        throw err;
    }
    return data;
}

let toastTimer;
function toast(msg, isErr = false) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (isErr ? " err" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 3000);
}

/* ---------- anneau de score (match %) ---------- */
const ring = (avg) => {
    const p = Math.round((avg || 0) / 5 * 100);
    return `<span class="ring" style="--p:${p}" title="${p}% de correspondance"><b>${p}%</b></span>`;
};
const DONUT_COLORS = ["#e50914", "#f5c518", "#46d369", "#1f6feb", "#a371f7", "#ff7b54", "#2ec4b6", "#db61a2", "#8892b0", "#c9a227"];

/* ---------- étoiles (demi-notes) ---------- */
function renderStars(el, value) {
    el.querySelectorAll(".star").forEach((s, i) => {
        s.style.setProperty("--f", Math.max(0, Math.min(1, value - i)) * 100 + "%");
    });
}

function starsHTML(cls = "") {
    return `<div class="stars ${cls}">${"<span class='star'>★</span>".repeat(5)}</div>`;
}

function valueFromEvent(e, starsEl) {
    const star = e.target.closest(".star");
    if (!star) return null;
    const idx = [...starsEl.children].indexOf(star);
    const r = star.getBoundingClientRect();
    return idx + (e.clientX - r.left < r.width / 2 ? 0.5 : 1);
}

// Widget interactif : onChange(value) à chaque clic
function bindStars(starsEl, initial, onChange) {
    let current = initial || 0;
    renderStars(starsEl, current);
    starsEl.addEventListener("mousemove", e => { const v = valueFromEvent(e, starsEl); if (v) renderStars(starsEl, v); });
    starsEl.addEventListener("mouseleave", () => renderStars(starsEl, current));
    starsEl.addEventListener("click", e => {
        const v = valueFromEvent(e, starsEl);
        if (v) { current = v; renderStars(starsEl, v); onChange(v); }
    });
    return { set(v) { current = v; renderStars(starsEl, v); } };
}

/* ---------- cartes & rangées ---------- */
function cardHTML(m) {
    const mine = state.ratings.get(m.movieId);
    // 1er essai : via notre serveur ; si ça échoue : directement depuis TMDB ; sinon : on affiche le titre
    const img = m.posterUrl
        ? `<img src="${m.posterUrl}" alt="${esc(m.title)}"
                onload="this.parentNode.classList.add('has-img')"
                onerror="if(!this.dataset.t){this.dataset.t=1;this.src=this.src.replace(/.*\\/api\\/tmdb\\/img\\//,'https://image.tmdb.org/t/p/')}else{this.remove()}">`
        : "";
    return `
    <div class="card" data-id="${m.movieId ?? ""}" data-tmdb="${m.tmdbId ?? ""}">
        <div class="card-fallback">${esc(m.title)}<small>${m.year ?? ""}</small></div>
        ${img}
        ${mine ? `<span class="my-badge">★ ${mine}</span>` : ""}
        <div class="card-overlay">
            <div class="card-actions"><span class="round play">▶</span><span class="round">★</span></div>
            <span class="card-title">${esc(m.title)}</span>
            <div class="card-meta">
                ${m.avgRating ? `<span class="match">${Math.round(m.avgRating / 5 * 100)}% pour vous</span>` : ""}
                ${m.avgRating ? `<span class="star-txt">★ ${m.avgRating}</span>` : m.tmdbRating ? `<span class="star-txt">★ ${m.tmdbRating}</span>` : ""}
                <span>${m.year ?? ""}</span>
                <span>${esc((m.genres || []).slice(0, 2).join(" · "))}</span>
            </div>
        </div>
    </div>`;
}

const skeletons = (n = 8) => Array.from({ length: n }, () => `<div class="card skel"></div>`).join("");

function rowHTML(id, title, cls = "") {
    return `
    <section class="row reveal ${cls}" id="${id}">
        <h2 class="row-title">${esc(title)}</h2>
        <div class="row-wrap">
            <button class="arrow left" aria-label="Précédent">‹</button>
            <div class="row-track">${skeletons()}</div>
            <button class="arrow right" aria-label="Suivant">›</button>
        </div>
    </section>`;
}

function fillRow(id, movies) {
    const row = document.getElementById(id);
    if (!row) return;
    if (!movies.length) { row.remove(); return; }
    $(".row-track", row).innerHTML = row.classList.contains("top10")
        ? movies.map((m, i) => `<div class="top-wrap"><span class="big-n">${i + 1}</span>${cardHTML(m)}</div>`).join("")
        : movies.map(cardHTML).join("");
    registerCards(row, movies);
}

// Associe chaque carte à son objet film (clic => modal)
function registerCards(root, movies) {
    root.querySelectorAll(".card[data-id]").forEach((el, i) => {
        el.onclick = () => openModal(movies[i]);
    });
}

document.addEventListener("click", e => {
    const arrow = e.target.closest(".arrow");
    if (!arrow) return;
    const track = $(".row-track", arrow.closest(".row-wrap"));
    track.scrollBy({ left: (arrow.classList.contains("left") ? -1 : 1) * track.clientWidth * 0.85 });
});

/* =========================================================
   MODAL DÉTAILS + ÉVALUATION RAPIDE
   ========================================================= */
let modalStarsCtl = null;

async function openModal(item) {
    const modal = $("#modal");
    const content = $("#modalContent");
    modal.hidden = false;
    document.body.classList.add("no-scroll");
    content.innerHTML = `<div class="m-hero"><div class="m-hero-in"><h2>${esc(item.title)}</h2></div></div><div class="m-body"><p>Chargement…</p></div>`;
    modal.scrollTop = 0;

    try {
        const url = item.movieId ? `/api/movies/${item.movieId}` : `/api/tmdb/movie/${item.tmdbId}`;
        const { movie } = await api(url);
        renderModal({ ...item, ...movie, overview: movie.overview || item.overview });
    } catch (err) {
        renderModal(item);
    }
}

function renderModal(m) {
    const content = $("#modalContent");
    const canRate = Boolean(m.movieId);
    const mine = state.ratings.get(m.movieId) || 0;

    content.innerHTML = `
    <div class="m-hero" id="mHero" style="${m.backdropUrl ? `background-image:url('${m.backdropUrl}')` : "background:linear-gradient(135deg,#3a1c1c,#111)"}">
        <div class="m-hero-in">
            <h2>${esc(m.title)}</h2>
            <div class="m-actions">
                ${m.trailerKey ? `<button class="btn btn-light" id="trailerBtn">▶ Bande-annonce</button>` : ""}
                ${canRate ? `<div class="rate-box">
                    ${starsHTML()}<span class="rv" id="rv">${mine ? mine + " / 5" : "Noter"}</span>
                    ${mine ? `<button class="link-danger" id="delRating">Supprimer</button>` : ""}
                </div>` : `<span class="chip">Hors dataset MovieLens : notation indisponible</span>`}
            </div>
        </div>
    </div>
    <div class="m-body">
        <div>
            <div class="m-meta">
                ${m.avgRating ? `${ring(m.avgRating)}<span class="star-txt">★ ${m.avgRating}/5</span><span>(${m.ratingCount} notes)</span>` : ""}
                ${m.tmdbRating ? `<span>TMDB ${m.tmdbRating}/10</span>` : ""}
                ${m.year ? `<span>${m.year}</span>` : ""}
                ${m.runtime ? `<span>${Math.floor(m.runtime / 60)}h${String(m.runtime % 60).padStart(2, "0")}</span>` : ""}
            </div>
            ${m.tagline ? `<p class="tagline">${esc(m.tagline)}</p>` : ""}
            <p class="overview">${esc(m.overview || "Synopsis indisponible.")}</p>
        </div>
        <div class="m-side">
            ${m.cast?.length ? `<div><span class="lbl">Distribution :</span> ${esc(m.cast.join(", "))}</div>` : ""}
            ${m.director ? `<div><span class="lbl">Réalisateur :</span> ${esc(m.director)}</div>` : ""}
            ${m.genres?.length ? `<div><span class="lbl">Genres :</span><div class="chips">${m.genres.map(g => `<span class="chip">${esc(g)}</span>`).join("")}</div></div>` : ""}
            ${m.tags?.length ? `<div style="margin-top:8px"><span class="lbl">Tags :</span><div class="chips">${m.tags.map(t => `<span class="chip">#${esc(t)}</span>`).join("")}</div></div>` : ""}
        </div>
    </div>`;

    if (m.trailerKey) {
        $("#trailerBtn").onclick = () => {
            $("#mHero").insertAdjacentHTML("beforeend",
                `<iframe src="https://www.youtube.com/embed/${m.trailerKey}?autoplay=1" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>`);
        };
    }

    if (canRate) {
        modalStarsCtl = bindStars($(".stars", content), mine, async v => {
            await saveRating(m.movieId, v);
            renderModal(m);
        });
        const del = $("#delRating");
        if (del) del.onclick = async () => { await removeRating(m.movieId); renderModal(m); };
    }
}

function closeModal() {
    $("#modal").hidden = true;
    $("#modalContent").innerHTML = "";
    document.body.classList.remove("no-scroll");
    if (currentView) currentView.refresh?.();
}
$("#modalClose").onclick = closeModal;
$("#modal").addEventListener("mousedown", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });

/* =========================================================
   ÉVALUATIONS (ajout / modification / suppression)
   ========================================================= */
async function loadMyRatings() {
    state.ratings = new Map();
    if (!state.userId) return [];
    try {
        const { ratings } = await api(`/api/ratings/user/${state.userId}`);
        ratings.forEach(r => state.ratings.set(r.movieId, r.rating));
        return ratings;
    } catch { return []; }
}

async function saveRating(movieId, rating, userId = state.userId) {
    if (!userId) return toast("Choisissez un utilisateur", true);
    try {
        // Déjà noté => PUT (modification), sinon POST (ajout)
        const exists = userId === state.userId ? state.ratings.has(movieId) : false;
        if (exists) await api(`/api/ratings/${userId}/${movieId}`, { method: "PUT", body: { rating } });
        else await api("/api/ratings", { method: "POST", body: { userId, movieId, rating } });
        if (userId === state.userId) state.ratings.set(movieId, rating);
        toast(`Note enregistrée : ${rating}/5`);
        return true;
    } catch (err) {
        if (err.status === 409) { // déjà noté par un autre profil non chargé : on bascule en PUT
            await api(`/api/ratings/${userId}/${movieId}`, { method: "PUT", body: { rating } });
            if (userId === state.userId) state.ratings.set(movieId, rating);
            toast(`Note modifiée : ${rating}/5`);
            return true;
        }
        toast(err.message, true);
        return false;
    }
}

async function removeRating(movieId) {
    try {
        await api(`/api/ratings/${state.userId}/${movieId}`, { method: "DELETE" });
        state.ratings.delete(movieId);
        toast("Évaluation supprimée");
    } catch (err) { toast(err.message, true); }
}

/* =========================================================
   VUES
   ========================================================= */
let currentView = null;

/* ---------- ACCUEIL ---------- */
function viewHome() {
    app.innerHTML = `
        <div class="hero skeleton" id="hero"><div class="hero-bgs"></div><div class="hero-content"></div><div class="hero-dots"></div></div>
        <div class="rows" id="rows">
            <div class="genre-bar">${state.genres.slice(0, 12).map(g => `<a class="gchip" href="#/catalogue?genre=${encodeURIComponent(g.name)}">${esc(g.name)}</a>`).join("")}</div>
            ${rowHTML("rowReco", "Recommandés pour vous")}
            ${rowHTML("rowTrending", "Tendances de la semaine (TMDB)")}
            ${rowHTML("rowPopular", "Populaires sur MovieRecom")}
            ${rowHTML("rowTop", "Top 10 des films les mieux notés", "top10")}
            ${HOME_GENRES.map(g => rowHTML("row-" + g, g)).join("")}
        </div>`;

    const io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && e.target.classList.add("in")), { threshold: 0.04 });
    document.querySelectorAll(".row").forEach(r => io.observe(r));

    const heroList = [];
    let heroIdx = 0;

    function showHero(i) {
        const m = heroList[i];
        const hero = $("#hero");
        if (!m || !hero) return;
        heroIdx = i;
        hero.classList.remove("skeleton");

        const bgs = $(".hero-bgs", hero);
        bgs.insertAdjacentHTML("beforeend", `<div class="hero-bg" style="background-image:url('${m.backdropUrl}')"></div>`);
        while (bgs.children.length > 2) bgs.firstElementChild.remove();

        const c = $(".hero-content", hero);
        c.classList.remove("swap"); void c.offsetWidth; c.classList.add("swap");
        c.innerHTML = `
            <span class="hero-tag">${m.movieId ? "À LA UNE" : "TENDANCE TMDB"}</span>
            <h1>${esc(m.title)}</h1>
            <div class="hero-meta">
                ${m.avgRating ? `<span class="match">${Math.round(m.avgRating / 5 * 100)}% pour vous</span>` : m.tmdbRating ? `<span class="match">★ ${m.tmdbRating}/10</span>` : ""}
                <span class="pill">${m.year ?? ""}</span>
                <span class="pill">HD</span>
                <span>${esc((m.genres || []).slice(0, 3).join(" • "))}</span>
            </div>
            <p>${esc(m.overview)}</p>
            <div class="hero-actions">
                <button class="btn btn-light" id="heroPlay">▶ Voir les détails</button>
                <button class="btn btn-glass" id="heroRate">★ Noter</button>
            </div>`;
        $("#heroPlay").onclick = $("#heroRate").onclick = () => openModal(m);

        $(".hero-dots", hero).innerHTML = heroList.map((_, k) => `<i class="${k === i ? "on" : ""}" data-k="${k}"></i>`).join("");
        $(".hero-dots", hero).querySelectorAll("i").forEach(d => d.onclick = () => { showHero(Number(d.dataset.k)); startHeroTimer(); });
    }

    function startHeroTimer() {
        clearInterval(window.heroTimer);
        window.heroTimer = setInterval(() => { if (heroList.length > 1) showHero((heroIdx + 1) % heroList.length); }, 9000);
    }

    const setHero = (movies) => {
        movies.filter(x => x.backdropUrl && x.overview && !heroList.some(h => h.title === x.title))
            .slice(0, 3).forEach(x => heroList.length < 5 && heroList.push(x));
        if (heroList.length && !$("#hero .hero-bg")) { showHero(0); startHeroTimer(); }
        else if (heroList.length) $(".hero-dots", $("#hero")).innerHTML = heroList.map((_, k) => `<i class="${k === heroIdx ? "on" : ""}" data-k="${k}"></i>`).join("");
    };

    const load = async (id, url, pick = d => d.movies, hero = false) => {
        try {
            const data = await api(url);
            const movies = pick(data);
            if (hero) setHero(movies);
            fillRow(id, movies);
        } catch { document.getElementById(id)?.remove(); }
    };

    // Chaque rangée apparaît dès que ses données arrivent
    if (state.userId) load("rowReco", `/api/recommendations/${state.userId}`, d => d.recommendations);
    else $("#rowReco").remove();

    load("rowPopular", "/api/movies?sort=popular&limit=20", d => d.movies, true);
    load("rowTrending", "/api/tmdb/trending", d => d.movies, true);
    load("rowTop", "/api/movies?sort=rating&limit=10");
    HOME_GENRES.forEach(g => load("row-" + g, `/api/movies?genre=${encodeURIComponent(g)}&sort=popular&limit=20`));

    return { refresh() { document.querySelectorAll(".my-badge").length; } };
}

/* ---------- CATALOGUE (interface 1) ---------- */
function viewCatalogue(params) {
    const q = { search: params.get("q") || "", genre: params.get("genre") || "", sort: params.get("sort") || "popular" };
    let page = 1;

    app.innerHTML = `
    <div class="page">
        <h1>Catalogue</h1>
        <p class="sub" id="count">Chargement…</p>
        <div class="toolbar">
            <input class="input grow" id="cSearch" placeholder="Rechercher un film par titre…" value="${esc(q.search)}">
            <select id="cGenre"><option value="">Tous les genres</option>${state.genres.map(g => `<option ${g.name === q.genre ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select>
            <select id="cSort">
                <option value="popular" ${q.sort === "popular" ? "selected" : ""}>Plus populaires</option>
                <option value="rating" ${q.sort === "rating" ? "selected" : ""}>Mieux notés</option>
                <option value="title" ${q.sort === "title" ? "selected" : ""}>Titre A → Z</option>
            </select>
        </div>
        <div class="grid" id="grid"></div>
        <div class="more"><button class="btn btn-outline" id="moreBtn" hidden>Charger plus</button></div>
    </div>`;

    const grid = $("#grid");
    let all = [];

    async function load(reset) {
        if (reset) { page = 1; all = []; grid.innerHTML = skeletons(12); }
        const params = new URLSearchParams({ page, limit: 30, sort: q.sort });
        if (q.search) params.set("search", q.search);
        if (q.genre) params.set("genre", q.genre);
        try {
            const data = await api("/api/movies?" + params);
            all = all.concat(data.movies);
            grid.innerHTML = all.map(cardHTML).join("") || `<p class="empty">Aucun film trouvé.</p>`;
            registerCards(grid, all);
            $("#count").textContent = `${data.total} film${data.total > 1 ? "s" : ""}`;
            $("#moreBtn").hidden = page >= data.pages;
        } catch (err) { grid.innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
    }

    $("#cSearch").oninput = debounce(e => { q.search = e.target.value.trim(); load(true); });
    $("#cGenre").onchange = e => { q.genre = e.target.value; load(true); };
    $("#cSort").onchange = e => { q.sort = e.target.value; load(true); };
    $("#moreBtn").onclick = () => { page++; load(false); };
    load(true);

    return { refresh() { grid.innerHTML = all.map(cardHTML).join(""); registerCards(grid, all); } };
}

/* ---------- ÉVALUATION (interface 2) ---------- */
function viewEvaluate() {
    let picked = null, value = 0, ctl;

    app.innerHTML = `
    <div class="page">
        <h1>Évaluer un film</h1>
        <p class="sub">Choisissez un utilisateur, un film et attribuez une note de 0,5 à 5.</p>
        <div class="eval-layout">
            <div class="panel">
                <h3 id="eTitle">Nouvelle évaluation</h3>
                <label>Utilisateur</label>
                <select class="input" id="eUser">${state.users.map(u => `<option value="${u}" ${u === state.userId ? "selected" : ""}>Utilisateur ${u}</option>`).join("")}</select>

                <label>Film</label>
                <div class="suggest">
                    <input class="input" id="eMovie" placeholder="Tapez un titre…" autocomplete="off">
                    <div class="suggest-list" id="eList" hidden></div>
                </div>
                <div id="ePicked"></div>

                <label>Note</label>
                <div class="rate-box" style="background:var(--bg)">
                    ${starsHTML()}<span class="rv" id="eVal">—</span>
                </div>

                <button class="btn btn-red" id="eSave" style="width:100%;margin-top:18px" disabled>Enregistrer l'évaluation</button>
                <p class="msg" id="eMsg"></p>
            </div>
            <div>
                <h3 style="margin-bottom:14px">Évaluations de l'utilisateur <span id="eUid"></span></h3>
                <div class="my-list" id="myList"><p class="empty">Chargement…</p></div>
            </div>
        </div>
    </div>`;

    const sync = () => { $("#eSave").disabled = !(picked && value && $("#eUser").value); };
    ctl = bindStars($(".stars"), 0, v => { value = v; $("#eVal").textContent = v + " / 5"; sync(); });

    // autocomplétion
    $("#eMovie").oninput = debounce(async e => {
        const term = e.target.value.trim();
        const list = $("#eList");
        if (term.length < 2) { list.hidden = true; return; }
        try {
            const { movies } = await api(`/api/movies?search=${encodeURIComponent(term)}&limit=8`);
            list.innerHTML = movies.map((m, i) => `<div class="suggest-item" data-i="${i}">
                ${m.posterUrl ? `<img src="${m.posterUrl}" alt="">` : `<span style="width:30px"></span>`}
                <span>${esc(m.title)} <small style="color:var(--muted)">${m.year ?? ""}</small></span></div>`).join("") || `<div class="suggest-item">Aucun résultat</div>`;
            list.hidden = false;
            list.querySelectorAll("[data-i]").forEach(el => el.onclick = () => {
                list.hidden = true;
                $("#eMovie").value = "";
                const m = movies[el.dataset.i];
                pickMovie(m, $("#eUser").value == state.userId ? state.ratings.get(m.movieId) : 0);
            });
        } catch { /* ignoré */ }
    });

    // Sélectionne un film dans le formulaire ; si une note existe déjà => mode « modification »
    function pickMovie(m, existing = 0) {
        picked = m;
        $("#ePicked").innerHTML = `<div class="picked">${m.posterUrl ? `<img src="${m.posterUrl}" alt="">` : ""}<div><strong>${esc(m.title)}</strong><br><small style="color:var(--muted)">${m.year ?? ""} · ${esc(m.genres.join(", "))}</small></div></div>`;
        value = existing || 0;
        ctl.set(value);
        $("#eVal").textContent = existing ? existing + " / 5 (actuelle)" : "—";
        $("#eTitle").textContent = existing ? "Modifier l'évaluation" : "Nouvelle évaluation";
        $("#eSave").textContent = existing ? "Modifier la note" : "Enregistrer l'évaluation";
        $("#eMsg").textContent = "";
        sync();
        if (existing) $(".panel").scrollIntoView({ behavior: "smooth", block: "start" });
    }

    $("#eUser").onchange = async e => { await selectUser(Number(e.target.value)); refreshList(); sync(); };

    $("#eSave").onclick = async () => {
        const msg = $("#eMsg");
        const ok = await saveRating(picked.movieId, value, Number($("#eUser").value));
        msg.className = "msg " + (ok ? "ok" : "err");
        msg.textContent = ok ? `« ${picked.title} » noté ${value}/5.` : "Échec de l'enregistrement.";
        if (ok) { refreshList(); $("#eTitle").textContent = "Nouvelle évaluation"; $("#eSave").textContent = "Enregistrer l'évaluation"; }
    };

    async function refreshList() {
        const uid = Number($("#eUser").value);
        $("#eUid").textContent = "#" + uid;
        const list = $("#myList");
        try {
            const { ratings } = await api(`/api/ratings/user/${uid}`);
            if (!ratings.length) { list.innerHTML = `<p class="empty">Aucune évaluation pour l'instant.</p>`; return; }
            list.innerHTML = ratings.slice(0, 50).map(r => `
                <div class="my-item" data-id="${r.movieId}">
                    ${r.movie.posterUrl ? `<img src="${r.movie.posterUrl}" alt="" data-open>` : `<span class="ph" data-open></span>`}
                    <div class="info"><strong data-open>${esc(r.movie.title)}</strong><small>${r.movie.year ?? ""} · ${esc(r.movie.genres.slice(0, 2).join(", "))}</small></div>
                    <div>${starsHTML("small readonly")}</div>
                    <button class="link-edit" data-edit>Modifier</button>
                    <button class="link-danger" data-del>Supprimer</button>
                </div>`).join("");
            list.querySelectorAll(".my-item").forEach((el, i) => {
                const r = ratings[i];
                renderStars($(".stars", el), r.rating);
                el.querySelectorAll("[data-open]").forEach(o => o.onclick = () => openModal(r.movie));
                $("[data-edit]", el).onclick = () => pickMovie(r.movie, r.rating);
                $("[data-del]", el).onclick = async () => { await removeRating(r.movieId); refreshList(); };
            });
        } catch (err) { list.innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
    }
    refreshList();
    return {};
}

/* ---------- RECOMMANDATIONS (interface 3) ---------- */
function viewRecommendations() {
    app.innerHTML = `
    <div class="page">
        <h1>Recommandations <span id="engineBadge"></span></h1>
        <p class="sub">10 films choisis d'après les utilisateurs qui ont les mêmes goûts que vous.</p>
        <div class="toolbar">
            <select id="rUser">${state.users.map(u => `<option value="${u}" ${u === state.userId ? "selected" : ""}>Utilisateur ${u}</option>`).join("")}</select>
            <button class="btn btn-red" id="rGo">Générer mes recommandations →</button>
        </div>
        <div class="reco-list" id="rList"></div>
    </div>`;

    const labels = { mongodb: "MongoDB · filtrage collaboratif", popularity: "Films populaires" };

    async function generate() {
        const uid = $("#rUser").value;
        if (!uid) return toast("Choisissez un utilisateur", true);
        const list = $("#rList");
        list.innerHTML = `<p class="empty">Calcul en cours…</p>`;
        try {
            const t0 = performance.now();
            const data = await api(`/api/recommendations/${uid}`);
            const ms = Math.round(performance.now() - t0);
            $("#engineBadge").innerHTML = `<span class="badge ${data.engine}">${labels[data.engine]} · ${ms} ms</span>`;
            list.innerHTML = data.recommendations.map((m, i) => `
                <div class="reco" data-i="${i}">
                    <div class="rank">${i + 1}</div>
                    ${m.posterUrl ? `<img src="${m.posterUrl}" alt="">` : `<span class="ph"></span>`}
                    <div style="flex:1">
                        <h4>${esc(m.title)} <small style="color:var(--muted);font-weight:400">${m.year ?? ""}</small></h4>
                        <div class="chips">${m.genres.slice(0, 3).map(g => `<span class="chip">${esc(g)}</span>`).join("")}</div>
                        <ul>${m.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>
                    </div>
                    ${m.avgRating ? ring(m.avgRating) : ""}
                </div>`).join("") || `<p class="empty">Pas encore de recommandations.</p>`;
            list.querySelectorAll(".reco").forEach(el => el.onclick = () => openModal(data.recommendations[el.dataset.i]));
        } catch (err) { list.innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
    }

    $("#rGo").onclick = generate;
    if (state.userId) generate();
    return {};
}

/* ---------- STATISTIQUES (interface 4) ---------- */
function viewStats() {
    app.innerHTML = `
    <div class="page">
        <h1>Statistiques</h1>
        <p class="sub">La plateforme en chiffres.</p>
        <div id="statsBody"><p class="empty">Chargement…</p></div>
    </div>`;

    api("/api/stats").then(s => {
        const max = Math.max(...s.popularGenres.map(g => g.ratings), 1);
        $("#statsBody").innerHTML = `
        <div class="stat-cards">
            <div class="stat-card"><span>Films</span><strong>${s.totalMovies.toLocaleString("fr-FR")}</strong></div>
            <div class="stat-card"><span>Utilisateurs</span><strong>${s.totalUsers.toLocaleString("fr-FR")}</strong></div>
            <div class="stat-card"><span>Évaluations</span><strong>${s.totalRatings.toLocaleString("fr-FR")}</strong></div>
        </div>
        <div class="stats-cols">
            <div class="panel">
                <h3>Genres les plus populaires</h3>
                <div class="donut-wrap">
                    <div class="donut" style="background:conic-gradient(${(() => {
                        const tot = s.popularGenres.reduce((a, g) => a + g.ratings, 0) || 1; let acc = 0;
                        return s.popularGenres.map((g, i) => { const from = acc; acc += g.ratings / tot * 100; return `${DONUT_COLORS[i % 10]} ${from}% ${acc}%`; }).join(",");
                    })()})"><span>TOP<br>${s.popularGenres.length}</span></div>
                    <div class="legend">${s.popularGenres.map((g, i) => `<span><i style="background:${DONUT_COLORS[i % 10]}"></i>${esc(g.name)}</span>`).join("")}</div>
                </div>
                ${s.popularGenres.map(g => `
                    <div class="bar-row"><span>${esc(g.name)}</span>
                    <div class="bar"><i style="width:${(g.ratings / max * 100).toFixed(1)}%"></i></div>
                    <em>${g.ratings.toLocaleString("fr-FR")}</em></div>`).join("")}
                <small style="color:var(--muted)">Nombre d'évaluations par genre</small>
            </div>
            <div class="panel">
                <h3>Films les mieux notés</h3>
                ${s.topMovies.map((m, i) => `
                    <div class="top-item" data-i="${i}">
                        <span class="n">${i + 1}</span>
                        ${m.posterUrl ? `<img src="${m.posterUrl}" alt="">` : `<span style="width:40px"></span>`}
                        <div class="t"><strong>${esc(m.title)}</strong><small>${m.year ?? ""} · ${m.ratingCount} notes</small></div>
                        <span class="star-txt">★ ${m.avgRating}</span>
                    </div>`).join("")}
            </div>
        </div>`;
        document.querySelectorAll(".top-item").forEach(el => el.onclick = () => openModal(s.topMovies[el.dataset.i]));
    }).catch(err => { $("#statsBody").innerHTML = `<p class="empty">${esc(err.message)}</p>`; });
    return {};
}

/* =========================================================
   ROUTEUR + PROFILS
   ========================================================= */
const routes = { home: viewHome, catalogue: viewCatalogue, evaluate: viewEvaluate, recommendations: viewRecommendations, stats: viewStats };

function route() {
    const hash = location.hash.replace(/^#\/?/, "");
    const [name, query = ""] = hash.split("?");
    const key = routes[name || "home"] ? name || "home" : "home";

    document.querySelectorAll(".nav-links a").forEach(a => a.classList.toggle("active", a.dataset.route === key));
    clearInterval(window.heroTimer);
    window.scrollTo(0, 0);
    currentView = routes[key](new URLSearchParams(query));
}

async function selectUser(id) {
    state.userId = id;
    if (id) localStorage.setItem("userId", id);
    $("#userSelect").value = id;
    $("#avatar").textContent = id ? String(id).slice(-2) : "?";
    await loadMyRatings();
}

async function loadUsers() {
    const { users } = await api("/api/ratings/users");
    state.users = users;
    $("#userSelect").innerHTML = users.map(u => `<option value="${u}">Utilisateur ${u}</option>`).join("");
    if (!users.includes(state.userId)) state.userId = users[0] || null;
}

$("#userSelect").onchange = async e => { await selectUser(Number(e.target.value)); route(); };

$("#newUserBtn").onclick = async () => {
    try {
        const { userId } = await api("/api/ratings/users", { method: "POST" });
        await loadUsers();
        await selectUser(userId);
        toast(`Utilisateur ${userId} créé`);
        route();
    } catch (err) { toast(err.message, true); }
};

function goSearch() {
    const v = $("#navSearch").value.trim();
    location.hash = v ? `#/catalogue?q=${encodeURIComponent(v)}` : "#/catalogue";
}
$("#navSearchForm").addEventListener("submit", e => { e.preventDefault(); goSearch(); });
$("#navSearch").addEventListener("input", debounce(goSearch, 450));

window.addEventListener("scroll", () => $("#navbar").classList.toggle("solid", window.scrollY > 40));
window.addEventListener("hashchange", route);

const PROFILE_COLORS = ["#e50914", "#1f6feb", "#2ea043", "#a371f7", "#d29922", "#db61a2"];

function profileGate() {
    return new Promise(resolve => {
        const pick = state.users.slice(0, 5);
        const gate = document.createElement("div");
        gate.className = "gate";
        gate.innerHTML = `
            <span class="logo big">${SITE_NAME}</span>
            <h2>Qui regarde ?</h2>
            <div class="profiles">
                ${pick.map((u, i) => `<button class="pf" data-u="${u}"><span class="pf-av" style="background:${PROFILE_COLORS[i]}">${"☺"}</span><span>Utilisateur ${u}</span></button>`).join("")}
                <button class="pf" data-new="1"><span class="pf-av add">＋</span><span>Nouveau profil</span></button>
            </div>
            <p class="gate-sub">Chaque profil a ses propres notes et ses recommandations.</p>`;
        document.body.appendChild(gate);

        gate.onclick = async e => {
            const b = e.target.closest(".pf");
            if (!b) return;
            let id = Number(b.dataset.u);
            if (b.dataset.new) {
                try { id = (await api("/api/ratings/users", { method: "POST" })).userId; await loadUsers(); }
                catch (err) { return toast(err.message, true); }
            }
            localStorage.setItem("profileChosen", "1");
            await selectUser(id);
            gate.classList.add("out");
            setTimeout(() => gate.remove(), 450);
            resolve();
        };
    });
}

(async function init() {
    try {
        await loadUsers();
        const g = await api("/api/movies/genres");
        state.genres = g.genres.filter(x => x.name);
        await selectUser(state.userId);
        if (!localStorage.getItem("profileChosen")) await profileGate();
    } catch (err) {
        app.innerHTML = `<div class="page"><h1>Serveur indisponible</h1><p class="sub">${esc(err.message)}. Vérifiez que MongoDB est lancé puis <code>npm start</code>.</p></div>`;
        return;
    }
    route();
})();