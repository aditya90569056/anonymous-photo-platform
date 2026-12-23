function showSearchMessage(message, type) {
    const el = document.getElementById("searchMessage");
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hideSearchMessage() {
    const el = document.getElementById("searchMessage");
    el.classList.add("d-none");
    el.textContent = "";
}

function photoPublicUrl(storagePath) {
    const { data } = supabaseClient.storage.from("photos").getPublicUrl(storagePath);
    return data.publicUrl;
}

function escapeHtml(value) {
    return window.AppAuth.escapeHtml(value);
}

function renderResults(profiles) {
    const container = document.getElementById("searchResults");

    if (!profiles || profiles.length === 0) {
        container.innerHTML = `
            <div class="card border-0 shadow-sm">
                <div class="card-body p-4 text-center text-secondary">
                    No matching visitors found.
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = profiles.map((profile) => {
        const profileUrl = `/profile.html?id=${encodeURIComponent(profile.public_id)}`;
        const photosHtml = (profile.photos || []).length > 0
            ? `<div class="row g-2 mt-3">${profile.photos.map((photo) => `
                <div class="col-4">
                    <a href="${profileUrl}">
                        <img src="${photoPublicUrl(photo.storage_path)}" class="img-fluid rounded search-photo-thumb" alt="Photo by ${escapeHtml(profile.display_name)}">
                    </a>
                </div>
            `).join("")}</div>`
            : '<p class="text-secondary small mt-3 mb-0">No photos uploaded yet.</p>';

        return `
            <div class="card border-0 shadow-sm mb-3">
                <div class="card-body p-4">
                    <div class="d-flex justify-content-between align-items-start">
                        <div>
                            <h3 class="mb-1">
                                <a href="${profileUrl}" class="text-decoration-none">${escapeHtml(profile.display_name)}</a>
                            </h3>
                            <p class="text-secondary small mb-0">Public ID: <strong class="visitor-id-chip">${escapeHtml(profile.public_id)}</strong></p>
                        </div>
                        <a href="${profileUrl}" class="btn btn-outline-primary btn-sm">View profile</a>
                    </div>
                    ${photosHtml}
                </div>
            </div>
        `;
    }).join("");
}

async function runSearch(event) {
    event.preventDefault();
    hideSearchMessage();

    const q = document.getElementById("searchInput").value.trim();
    const container = document.getElementById("searchResults");
    const button = document.getElementById("searchBtn");

    if (!q) {
        showSearchMessage("Enter a public ID or nickname to search.", "warning");
        return;
    }

    button.disabled = true;
    container.innerHTML = '<div class="text-secondary">Searching...</div>';

    try {
        const result = await window.AppAuth.authFetch(
            `/api/search?q=${encodeURIComponent(q)}`,
            { method: "GET" }
        );
        renderResults(result.profiles || []);
    } catch (error) {
        console.error("Search failed:", error);
        container.innerHTML = "";
        showSearchMessage(error.message || "Could not search visitors.", "danger");
    } finally {
        button.disabled = false;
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
    document.getElementById("searchForm").addEventListener("submit", runSearch);

    // Support linking straight to a search with ?q=...
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) {
        document.getElementById("searchInput").value = q;
        await runSearch({ preventDefault() {} });
    }
});
