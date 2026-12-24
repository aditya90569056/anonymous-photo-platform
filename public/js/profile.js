function reportLink(type, id) {
    return `/report.html?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
}

function showPageMessage(message, type) {
    const el = document.getElementById("pageMessage");
    if (!el) return;

    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hidePageMessage() {
    const el = document.getElementById("pageMessage");
    if (!el) return;
    el.classList.add("d-none");
    el.textContent = "";
}

function formatDate(isoString) {
    if (!isoString) return "-";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric"
    });
}

function getRequestedPublicId() {
    const params = new URLSearchParams(window.location.search);
    return (params.get("id") || "").trim();
}

function renderProfile(profile, isOwnProfile) {
    document.getElementById("profileName").textContent = profile.display_name;
    document.getElementById("profilePublicId").textContent = profile.public_id;
    document.getElementById("profileCreatedAt").textContent = formatDate(profile.created_at);
    document.title = `${profile.display_name} (${profile.public_id}) - RateMyMate`;

    const avatar = document.getElementById("profileAvatar");
    if (avatar) {
        const words = String(profile.display_name || "").trim().split(/\s+/).filter(Boolean);
        avatar.textContent = words.length >= 2
            ? (words[0][0] + words[1][0]).toUpperCase()
            : String(profile.display_name || "✦").slice(0, 2).toUpperCase();
    }

    const reportLinkEl = document.getElementById("reportProfileLink");
    if (reportLinkEl) {
        reportLinkEl.href = reportLink("profile", profile.public_id);
        reportLinkEl.classList.toggle("d-none", !!isOwnProfile);
    }
}

function renderProfileHighlights(data) {
    const esc = window.AppAuth.escapeHtml;
    const badgesEl = document.getElementById("profileBadges");
    const statsEl = document.getElementById("profileStats");
    if (!badgesEl || !statsEl || !data) return;

    badgesEl.innerHTML = (data.badges || []).map((badge) => `
        <span class="badge-chip" data-tone="${esc(badge.tone || "nebula")}">
            <span aria-hidden="true">${esc(badge.icon || "✦")}</span>
            <span>${esc(badge.label)}</span>
        </span>
    `).join("");

    const stats = data.stats || {};
    const tiles = [
        { value: stats.photo_count ?? 0, label: "Photos" },
        { value: stats.photo_average_rating !== null && stats.photo_average_rating !== undefined
            ? `★ ${Number(stats.photo_average_rating).toFixed(1)}` : "—", label: "Photo rating" },
        { value: stats.presentation_average_rating !== null && stats.presentation_average_rating !== undefined
            ? `★ ${Number(stats.presentation_average_rating).toFixed(1)}` : "—", label: "Profile feedback" },
        { value: stats.comment_count ?? 0, label: "Comments" }
    ];

    statsEl.innerHTML = tiles.map((tile) => `
        <div class="stat-tile">
            <span class="stat-value">${esc(tile.value)}</span>
            <span class="stat-label">${esc(tile.label)}</span>
        </div>
    `).join("");
}

async function loadProfileHighlights(publicId) {
    try {
        const data = await window.AppAuth.authFetch(
            `/api/discover/profiles/${encodeURIComponent(publicId)}`,
            { method: "GET" }
        );
        renderProfileHighlights(data);
    } catch (error) {
        console.error("Profile highlights failed:", error);
        // Existing profile features remain fully functional without highlights.
    }
}

function photoPublicUrl(storagePath) {
    const { data } = supabaseClient.storage.from("photos").getPublicUrl(storagePath);
    return data.publicUrl;
}

function renderProfileRatingSummary(summary) {
    const summaryEl = document.getElementById("profileRatingSummary");
    if (!summary.count) {
        summaryEl.textContent = "No feedback yet.";
    } else {
        summaryEl.textContent = `Average: ${Number(summary.average).toFixed(1)} / 5 (${summary.count} rating${summary.count === 1 ? "" : "s"})`;
    }
}

function renderProfileRatingButtons(publicId, myScore, isOwnProfile) {
    const container = document.getElementById("profileRatingButtons");
    const statusEl = document.getElementById("profileRatingStatus");

    if (isOwnProfile) {
        container.innerHTML = "";
        statusEl.textContent = "You cannot rate your own profile.";
        return;
    }

    container.innerHTML = [1, 2, 3, 4, 5].map((score) => {
        const active = Number(myScore) === score;
        return `
            <button
                type="button"
                class="btn btn-sm ${active ? "btn-warning" : "btn-outline-secondary"}"
                data-profile-score="${score}"
                aria-label="Rate profile ${score} out of 5"
            >${score}</button>
        `;
    }).join("");

    statusEl.textContent = myScore ? `Your feedback: ${myScore}/5` : "You have not rated this profile yet.";

    container.querySelectorAll("[data-profile-score]").forEach((button) => {
        button.addEventListener("click", async () => {
            const score = Number(button.getAttribute("data-profile-score"));
            await submitProfileRating(publicId, score);
        });
    });
}

async function loadProfileRating(publicId) {
    const statusEl = document.getElementById("profileRatingStatus");
    try {
        const result = await window.AppAuth.authFetch(
            `/api/ratings/profile/${encodeURIComponent(publicId)}/summary`,
            { method: "GET" }
        );
        renderProfileRatingSummary(result);
        renderProfileRatingButtons(publicId, result.myScore, result.isOwnProfile);
    } catch (error) {
        console.error("Load profile rating failed:", error);
        statusEl.textContent = error.message || "Could not load profile feedback.";
    }
}

async function submitProfileRating(publicId, score) {
    const statusEl = document.getElementById("profileRatingStatus");
    const container = document.getElementById("profileRatingButtons");
    container.querySelectorAll("button").forEach((btn) => { btn.disabled = true; });
    statusEl.textContent = "Saving feedback...";

    try {
        const result = await window.AppAuth.authFetch(
            `/api/ratings/profile/${encodeURIComponent(publicId)}`,
            {
                method: "PUT",
                body: JSON.stringify({ score })
            }
        );

        renderProfileRatingSummary(result);
        renderProfileRatingButtons(publicId, result.myScore, false);
        statusEl.textContent = `Your feedback: ${result.myScore}/5`;
    } catch (error) {
        console.error("Submit profile rating failed:", error);
        statusEl.textContent = error.message || "Could not save feedback.";
        container.querySelectorAll("button").forEach((btn) => { btn.disabled = false; });
    }
}

async function loadProfilePhotos(publicId) {
    const container = document.getElementById("profilePhotos");
    container.innerHTML = '<div class="text-secondary">Loading photos...</div>';

    try {
        const result = await window.AppAuth.authFetch(
            `/api/photos/by-profile/${encodeURIComponent(publicId)}`,
            { method: "GET" }
        );

        const photos = result.photos || [];
        if (photos.length === 0) {
            container.innerHTML = '<div class="text-secondary">No photos uploaded yet.</div>';
            return;
        }

        container.innerHTML = photos.map((photo) => {
            const url = photoPublicUrl(photo.storage_path);
            const caption = photo.caption
                ? window.AppAuth.escapeHtml(photo.caption)
                : '<span class="text-secondary">No caption</span>';

            return `
                <div class="col-md-6">
                    <div class="card h-100 border-0 shadow-sm">
                        <img src="${url}" class="card-img-top photo-thumb" alt="Uploaded photo">
                        <div class="card-body">
                            <div class="d-flex justify-content-between align-items-center gap-2">
                                <p class="card-text mb-0">${caption}</p>
                                <a href="${reportLink("photo", photo.id)}" class="btn btn-link btn-sm p-0 text-secondary" title="Report this photo">Report</a>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join("");
    } catch (error) {
        console.error("Load profile photos failed:", error);
        container.innerHTML = '<div class="text-danger">Could not load photos.</div>';
    }
}

async function saveNickname(event) {
    event.preventDefault();

    const input = document.getElementById("nicknameInput");
    const button = document.getElementById("saveNicknameBtn");
    const status = document.getElementById("saveStatus");
    const newName = input.value.trim();

    status.textContent = "";
    hidePageMessage();

    if (newName.length < 2 || newName.length > 30) {
        showPageMessage("Nickname must be between 2 and 30 characters.", "warning");
        return;
    }

    button.disabled = true;
    status.textContent = "Saving...";

    try {
        const result = await window.AppAuth.authFetch("/api/users/profile", {
            method: "PATCH",
            body: JSON.stringify({ display_name: newName })
        });

        const updated = result.profile;
        renderProfile(updated, true);
        window.AppAuth.renderVisitorNav(updated);

        status.textContent = "Saved.";
        showPageMessage("Your nickname was updated.", "success");
    } catch (error) {
        console.error("Nickname update failed:", error);
        status.textContent = "";
        showPageMessage(error.message || "Could not update nickname.", "danger");
    } finally {
        button.disabled = false;
    }
}

function setupNicknameForm(profile) {
    const section = document.getElementById("editSection");
    const input = document.getElementById("nicknameInput");
    const form = document.getElementById("nicknameForm");

    section.classList.remove("d-none");
    input.value = profile.display_name;
    form.addEventListener("submit", saveNickname);
}

async function loadProfilePage() {
    try {
        // Make sure we have an anonymous session and our own profile.
        const myProfile = await window.AppAuth.initializeVisitor();
        if (!myProfile) {
            showPageMessage("Could not start your anonymous session. Please refresh the page.", "danger");
            return;
        }

        let publicId = getRequestedPublicId();

        // If no ?id= was provided, show the current visitor's own profile.
        if (!publicId) {
            publicId = myProfile.public_id;
            const url = new URL(window.location.href);
            url.searchParams.set("id", publicId);
            window.history.replaceState({}, "", url);
        }

        const result = await window.AppAuth.authFetch(
            `/api/users/profiles/${encodeURIComponent(publicId)}`,
            { method: "GET" }
        );

        renderProfile(result.profile, result.isOwnProfile);

        if (result.isOwnProfile) {
            setupNicknameForm(result.profile);
        }

        await Promise.all([
            loadProfileHighlights(result.profile.public_id),
            loadProfileRating(result.profile.public_id)
        ]);
        await loadProfilePhotos(result.profile.public_id);

        window.AppComments.mountComments(
            "profile",
            result.profile.public_id,
            document.getElementById("profileCommentsCard")
        );
    } catch (error) {
        console.error("Profile page error:", error);
        showPageMessage(error.message || "Could not load this profile.", "danger");
        document.getElementById("profileName").textContent = "Profile unavailable";
    }
}

function onReady(fn) {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", fn);
    } else {
        fn();
    }
}

onReady(loadProfilePage);
