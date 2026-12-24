let boardData = null;
let activeBoard = "photos";

function showBoardMessage(message, type) {
    const el = document.getElementById("boardMessage");
    if (!el) return;
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hideBoardMessage() {
    const el = document.getElementById("boardMessage");
    if (!el) return;
    el.classList.add("d-none");
    el.textContent = "";
}

function renderPhotoRow(photo) {
    const esc = window.AppAuth.escapeHtml;
    const name = esc(photo.author?.display_name || "Unknown visitor");
    const publicId = esc(photo.author?.public_id || "");
    const profileHref = photo.author?.public_id
        ? `/profile.html?id=${encodeURIComponent(photo.author.public_id)}`
        : "#";
    const caption = photo.caption ? esc(photo.caption) : '<span class="v2-muted">No caption</span>';
    const avg = photo.average_rating !== null && photo.average_rating !== undefined
        ? Number(photo.average_rating).toFixed(1)
        : "-";

    return `
        <article class="leaderboard-row" data-rank="${photo.rank}">
            <div class="rank-medal" aria-label="Rank ${photo.rank}">#${photo.rank}</div>
            <img src="${window.AppFeed.photoPublicUrl(photo.storage_path)}" class="leaderboard-thumb" alt="Photo by ${name}">
            <div class="leaderboard-info">
                <div class="leaderboard-title">${caption}</div>
                <div class="small">
                    By <a href="${profileHref}" class="text-decoration-none">${name}</a>
                    ${publicId ? `<span class="mono v2-muted">(${publicId})</span>` : ""}
                </div>
                <div class="small v2-muted">💬 ${photo.comment_count || 0} · Weighted ${Number(photo.bayesian_rating).toFixed(2)}</div>
            </div>
            <div class="leaderboard-score">
                <span class="score-value">★ ${avg}</span>
                <span class="score-meta">${photo.rating_count} rating${photo.rating_count === 1 ? "" : "s"}</span>
            </div>
        </article>
    `;
}

function renderProfileRow(profile) {
    const esc = window.AppAuth.escapeHtml;
    const name = esc(profile.display_name || "Unknown visitor");
    const publicId = esc(profile.public_id || "");
    const href = `/profile.html?id=${encodeURIComponent(profile.public_id)}`;
    const cover = profile.cover_photo
        ? `<img src="${window.AppFeed.photoPublicUrl(profile.cover_photo.storage_path)}" class="leaderboard-thumb" alt="Photo by ${name}">`
        : `<div class="leaderboard-thumb d-flex align-items-center justify-content-center" aria-hidden="true">✦</div>`;
    const avg = profile.presentation?.average !== null && profile.presentation?.average !== undefined
        ? Number(profile.presentation.average).toFixed(1)
        : "-";

    return `
        <article class="leaderboard-row" data-rank="${profile.rank}">
            <div class="rank-medal" aria-label="Rank ${profile.rank}">#${profile.rank}</div>
            ${cover}
            <div class="leaderboard-info">
                <div class="leaderboard-title"><a href="${href}" class="text-decoration-none">${name}</a></div>
                <div class="small mono v2-muted">${publicId}</div>
                <div class="small v2-muted">🖼 ${profile.photo_count} · 💬 ${profile.comment_count}</div>
            </div>
            <div class="leaderboard-score">
                <span class="score-value">★ ${avg}</span>
                <span class="score-meta">${profile.presentation.count} rating${profile.presentation.count === 1 ? "" : "s"}</span>
            </div>
        </article>
    `;
}

function renderBoard() {
    const content = document.getElementById("boardContent");
    if (!boardData) return;

    document.querySelectorAll("[data-board-tab]").forEach((tab) => {
        const active = tab.getAttribute("data-board-tab") === activeBoard;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
    });

    const rows = activeBoard === "photos" ? boardData.photos || [] : boardData.profiles || [];
    content.innerHTML = rows.length > 0
        ? rows.map(activeBoard === "photos" ? renderPhotoRow : renderProfileRow).join("")
        : `<div class="v2-empty">No ${activeBoard === "photos" ? "photo" : "profile"} ratings yet. Rate a photo or profile to start the leaderboard.</div>`;

    document.getElementById("boardMethod").textContent = boardData.method || "";
}

async function loadBoards() {
    const btn = document.getElementById("refreshBoardsBtn");
    btn.disabled = true;
    hideBoardMessage();

    try {
        boardData = await window.AppAuth.authFetch("/api/discover/leaderboards", { method: "GET" });
        renderBoard();
    } catch (error) {
        console.error("Leaderboards load failed:", error);
        showBoardMessage(error.message || "Could not load leaderboards.", "danger");
    } finally {
        btn.disabled = false;
    }
}

function onReady(fn) {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", fn);
    } else {
        fn();
    }
}

onReady(async () => {
    await window.AppAuth.initializeVisitor();

    document.querySelectorAll("[data-board-tab]").forEach((tab) => {
        tab.addEventListener("click", () => {
            activeBoard = tab.getAttribute("data-board-tab");
            renderBoard();
        });
    });
    document.getElementById("refreshBoardsBtn").addEventListener("click", loadBoards);

    await loadBoards();
});
