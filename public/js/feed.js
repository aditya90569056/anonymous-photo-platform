const FEED_LIMIT = 12;
let feedOffset = 0;
let feedLoading = false;
const mountedCommentPanels = new Set();

function reportLink(type, id) {
    return `/report.html?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
}

function showFeedMessage(message, type) {
    const el = document.getElementById("feedMessage");
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hideFeedMessage() {
    const el = document.getElementById("feedMessage");
    el.classList.add("d-none");
    el.textContent = "";
}

function photoPublicUrl(storagePath) {
    const { data } = supabaseClient.storage.from("photos").getPublicUrl(storagePath);
    return data.publicUrl;
}

function formatDate(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString();
}

function renderStarsSummary(ratingCount, averageRating) {
    if (!ratingCount) {
        return '<span class="text-secondary small">No ratings yet</span>';
    }
    return `<span class="small">⭐ ${Number(averageRating).toFixed(1)} (${ratingCount})</span>`;
}

function renderRatingButtons(photoId, myRating) {
    const buttons = [1, 2, 3, 4, 5].map((score) => {
        const active = Number(myRating) === score;
        return `
            <button
                type="button"
                class="btn btn-sm ${active ? "btn-warning" : "btn-outline-secondary"} rating-star-btn"
                data-rate-photo="${window.AppAuth.escapeHtml(photoId)}"
                data-score="${score}"
                aria-label="Rate ${score} out of 5"
                title="${score}/5"
            >${score}</button>
        `;
    }).join("");

    return `
        <div class="mt-3">
            <div class="small text-secondary mb-1">Rate this photo (1-5)</div>
            <div class="d-flex gap-1 flex-wrap">${buttons}</div>
            <div class="small text-secondary mt-1" data-rating-status="${window.AppAuth.escapeHtml(photoId)}">
                ${myRating ? `Your rating: ${myRating}/5` : "You have not rated this photo yet."}
            </div>
        </div>
    `;
}

function createPhotoCard(photo) {
    const url = photoPublicUrl(photo.storage_path);
    const caption = photo.caption
        ? window.AppAuth.escapeHtml(photo.caption)
        : '<span class="text-secondary">No caption</span>';
    const authorName = window.AppAuth.escapeHtml(photo.author?.display_name || "Unknown visitor");
    const publicId = window.AppAuth.escapeHtml(photo.author?.public_id || "");
    const profileLink = photo.author?.public_id
        ? `/profile.html?id=${encodeURIComponent(photo.author.public_id)}`
        : "#";
    const myRating = photo.my_rating ?? photo.myScore ?? null;
    const avg = photo.average_rating ?? photo.average ?? null;

    return `
        <div class="col-12 col-md-6 col-lg-4">
            <article class="card h-100 border-0 shadow-sm photo-card" data-photo-card="${window.AppAuth.escapeHtml(photo.id)}">
                <img src="${url}" class="card-img-top photo-thumb" alt="Photo uploaded by ${authorName}">
                <div class="card-body">
                    <p class="card-text mb-2">${caption}</p>
                    <p class="mb-2 small">
                        By <a href="${profileLink}" class="text-decoration-none">${authorName}</a>
                        ${publicId ? `<span class="mono text-secondary">(${publicId})</span>` : ""}
                    </p>
                    <div class="d-flex justify-content-between align-items-center small text-secondary">
                        <span data-rating-summary="${window.AppAuth.escapeHtml(photo.id)}">${renderStarsSummary(photo.rating_count, avg)}</span>
                        <span>💬 ${photo.comment_count || 0}</span>
                    </div>
                    ${renderRatingButtons(photo.id, myRating)}
                </div>
                <div class="card-footer bg-white border-0 pt-0">
                    <div class="d-flex justify-content-between align-items-center">
                        <small class="text-secondary">${window.AppAuth.escapeHtml(formatDate(photo.created_at))}</small>
                        <div class="d-flex align-items-center gap-3">
                            <button type="button" class="btn btn-link btn-sm p-0" data-toggle-comments="${window.AppAuth.escapeHtml(photo.id)}">
                                💬 <span data-comment-badge="${window.AppAuth.escapeHtml(photo.id)}">${photo.comment_count || 0}</span>
                            </button>
                            <a href="${reportLink("photo", photo.id)}" class="btn btn-link btn-sm p-0 text-secondary" title="Report this photo">Report</a>
                        </div>
                    </div>
                    <div class="border-top mt-3 pt-3 d-none" data-comment-panel="${window.AppAuth.escapeHtml(photo.id)}">
                        <div class="small fw-semibold mb-2">Comments</div>
                        <div data-comment-status class="small mb-2"></div>
                        <div data-comment-list></div>
                        <form data-comment-form class="mt-3" novalidate>
                            <div class="input-group input-group-sm">
                                <textarea class="form-control" data-comment-input rows="1" maxlength="500" placeholder="Write a comment..."></textarea>
                                <button type="submit" class="btn btn-primary">Post</button>
                            </div>
                            <div class="form-text">Up to 500 characters. Be respectful.</div>
                        </form>
                        <button type="button" class="btn btn-link btn-sm p-0 mt-2 d-none" data-comment-load-more>Load more comments</button>
                    </div>
                </div>
            </article>
        </div>
    `;
}

function handleToggleComments(event) {
    const button = event.target.closest("[data-toggle-comments]");
    if (!button) return;

    const photoId = button.getAttribute("data-toggle-comments");
    const panel = document.querySelector(`[data-comment-panel="${CSS.escape(photoId)}"]`);
    if (!panel) return;

    panel.classList.toggle("d-none");
    if (panel.classList.contains("d-none")) return;

    if (!mountedCommentPanels.has(photoId)) {
        mountedCommentPanels.add(photoId);
        const badge = document.querySelector(`[data-comment-badge="${CSS.escape(photoId)}"]`);
        window.AppComments.mountComments("photo", photoId, panel, {
            onCountChange: (count) => {
                if (badge) badge.textContent = String(count);
            }
        });
    }
}

async function handleRatingClick(event) {
    const button = event.target.closest("[data-rate-photo]");
    if (!button) return;

    const photoId = button.getAttribute("data-rate-photo");
    const score = Number(button.getAttribute("data-score"));
    const statusEl = document.querySelector(`[data-rating-status="${CSS.escape(photoId)}"]`);
    const summaryEl = document.querySelector(`[data-rating-summary="${CSS.escape(photoId)}"]`);
    const card = document.querySelector(`[data-photo-card="${CSS.escape(photoId)}"]`);

    if (!photoId || !score) return;

    card?.querySelectorAll("[data-rate-photo]").forEach((btn) => { btn.disabled = true; });
    if (statusEl) statusEl.textContent = "Saving rating...";

    try {
        const result = await window.AppAuth.authFetch(`/api/ratings/photo/${encodeURIComponent(photoId)}`, {
            method: "PUT",
            body: JSON.stringify({ score })
        });

        const myScore = result.myScore ?? result.my_rating ?? score;
        const count = result.count ?? result.rating_count ?? 0;
        const avg = result.average ?? result.average_rating ?? null;

        if (summaryEl) summaryEl.innerHTML = renderStarsSummary(count, avg);
        if (statusEl) statusEl.textContent = `Your rating: ${myScore}/5`;

        card?.querySelectorAll("[data-rate-photo]").forEach((btn) => {
            const btnScore = Number(btn.getAttribute("data-score"));
            btn.classList.toggle("btn-warning", btnScore === Number(myScore));
            btn.classList.toggle("btn-outline-secondary", btnScore !== Number(myScore));
        });
    } catch (error) {
        console.error("Photo rating failed:", error);
        if (statusEl) {
            const d = error.result?.diagnostic;
            statusEl.textContent = d
                ? `${error.message} (${d.step}, ${d.code}: ${d.message})`
                : (error.message || "Could not save rating.");
        }
    } finally {
        card?.querySelectorAll("[data-rate-photo]").forEach((btn) => { btn.disabled = false; });
    }
}

async function loadFeed({ reset = false } = {}) {
    if (feedLoading) return;
    feedLoading = true;

    const feedEl = document.getElementById("photoFeed");
    const loadMoreBtn = document.getElementById("loadMoreBtn");

    if (reset) {
        feedOffset = 0;
        feedEl.innerHTML = '<div class="text-secondary">Loading photos...</div>';
        hideFeedMessage();
    }

    loadMoreBtn.disabled = true;

    try {
        const result = await window.AppAuth.authFetch(
            `/api/photos?limit=${FEED_LIMIT}&offset=${feedOffset}`,
            { method: "GET" }
        );

        const photos = result.photos || [];

        if (reset) {
            feedEl.innerHTML = "";
        }

        if (photos.length === 0 && feedOffset === 0) {
            feedEl.innerHTML = `
                <div class="col-12">
                    <div class="card border-0 shadow-sm">
                        <div class="card-body p-4 text-center text-secondary">
                            No photos yet. Be the first to <a href="/upload.html">upload one</a>.
                        </div>
                    </div>
                </div>
            `;
            loadMoreBtn.classList.add("d-none");
            return;
        }

        const html = photos.map(createPhotoCard).join("");
        feedEl.insertAdjacentHTML("beforeend", html);

        feedOffset += photos.length;

        const hasMore = !!result.pagination?.hasMore;
        loadMoreBtn.classList.toggle("d-none", !hasMore);
    } catch (error) {
        console.error("Feed load failed:", error);
        if (feedOffset === 0) {
            feedEl.innerHTML = "";
        }
        showFeedMessage(error.message || "Could not load photos.", "danger");
    } finally {
        feedLoading = false;
        loadMoreBtn.disabled = false;
        loadMoreBtn.textContent = "Load more";
    }
}

function onReady(fn) {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", fn);
    } else {
        fn();
    }
}

// Shared photo-card helpers for other pages (Explore, Leaderboards).
window.AppFeed = {
    reportLink,
    photoPublicUrl,
    formatDate,
    renderStarsSummary,
    renderRatingButtons,
    createPhotoCard,
    handleRatingClick,
    handleToggleComments,
    loadFeed
};

onReady(async () => {
    const feedEl = document.getElementById("photoFeed");
    if (!feedEl) return;

    await window.AppAuth.initializeVisitor();

    feedEl.addEventListener("click", handleRatingClick);
    feedEl.addEventListener("click", handleToggleComments);
    document.getElementById("refreshFeedBtn")?.addEventListener("click", () => loadFeed({ reset: true }));
    document.getElementById("loadMoreBtn")?.addEventListener("click", () => loadFeed({ reset: false }));

    await loadFeed({ reset: true });
});
