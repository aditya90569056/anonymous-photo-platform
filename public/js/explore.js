function showExploreMessage(message, type) {
    const el = document.getElementById("exploreMessage");
    if (!el) return;
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hideExploreMessage() {
    const el = document.getElementById("exploreMessage");
    if (!el) return;
    el.classList.add("d-none");
    el.textContent = "";
}

function createPopularProfileCard(profile) {
    const esc = window.AppAuth.escapeHtml;
    const name = esc(profile.display_name || "Unknown visitor");
    const publicId = esc(profile.public_id || "");
    const profileHref = `/profile.html?id=${encodeURIComponent(profile.public_id || "")}`;
    const cover = profile.cover_photo
        ? `<img src="${window.AppFeed.photoPublicUrl(profile.cover_photo.storage_path)}" class="explore-cover" alt="Photo by ${name}">`
        : `<div class="explore-cover-empty" aria-hidden="true">✦</div>`;
    const presentation = profile.presentation?.average !== null && profile.presentation?.average !== undefined
        ? `★ ${Number(profile.presentation.average).toFixed(1)} (${profile.presentation.count})`
        : "No profile feedback yet";
    const photoRating = profile.photo_ratings?.average !== null && profile.photo_ratings?.average !== undefined
        ? `★ ${Number(profile.photo_ratings.average).toFixed(1)} (${profile.photo_ratings.count})`
        : "No photo ratings yet";

    return `
        <div class="col-12 col-md-6 col-lg-4">
            <article class="card h-100 border-0 shadow-sm explore-profile-card">
                ${cover}
                <div class="card-body">
                    <h3 class="mb-1">${name}</h3>
                    <p class="mb-3"><span class="visitor-id-chip">${publicId}</span></p>
                    <div class="explore-profile-stats small">
                        <span>🖼 ${profile.photo_count} photo${profile.photo_count === 1 ? "" : "s"}</span>
                        <span>💬 ${profile.comment_count}</span>
                        <span>${photoRating}</span>
                    </div>
                    <div class="small text-secondary mb-3">Profile feedback: ${presentation}</div>
                    <a href="${profileHref}" class="btn btn-outline-primary btn-sm">View profile</a>
                </div>
            </article>
        </div>
    `;
}

async function loadExplore() {
    const photosEl = document.getElementById("trendingPhotos");
    const profilesEl = document.getElementById("popularProfiles");
    const refreshBtn = document.getElementById("refreshExploreBtn");

    refreshBtn.disabled = true;
    hideExploreMessage();

    try {
        const result = await window.AppAuth.authFetch("/api/discover/explore?limit=8", { method: "GET" });
        const photos = result.trending_photos || [];
        const profiles = result.popular_profiles || [];

        photosEl.innerHTML = photos.length > 0
            ? photos.map(window.AppFeed.createPhotoCard).join("")
            : `<div class="col-12"><div class="card border-0 shadow-sm"><div class="card-body p-4 text-center v2-muted">No trending photos yet. <a href="/upload.html">Upload a photo</a> to start.</div></div></div>`;

        profilesEl.innerHTML = profiles.length > 0
            ? profiles.map(createPopularProfileCard).join("")
            : `<div class="col-12"><div class="card border-0 shadow-sm"><div class="card-body p-4 text-center v2-muted">No popular profiles yet.</div></div></div>`;
    } catch (error) {
        console.error("Explore load failed:", error);
        showExploreMessage(error.message || "Could not load Explore.", "danger");
    } finally {
        refreshBtn.disabled = false;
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

    const photosEl = document.getElementById("trendingPhotos");
    photosEl.addEventListener("click", window.AppFeed.handleRatingClick);
    photosEl.addEventListener("click", window.AppFeed.handleToggleComments);
    document.getElementById("refreshExploreBtn").addEventListener("click", loadExplore);

    await loadExplore();
});
