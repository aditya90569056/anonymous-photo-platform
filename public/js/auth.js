// Shared anonymous-auth helpers used by all pages.
// This file depends on /js/supabase.js being loaded first.

async function ensureAnonymousSession() {
    // 1) Reuse an existing session if we already have one.
    const { data: sessionData, error: sessionError } =
        await supabaseClient.auth.getSession();

    if (sessionError) {
        throw sessionError;
    }

    if (sessionData.session) {
        return sessionData.session;
    }

    // 2) Otherwise create a new anonymous session (first visit on this browser).
    const { data, error } = await supabaseClient.auth.signInAnonymously();
    if (error) throw error;

    return data.session;
}

async function authFetch(path, options = {}) {
    // Helper for calling our own backend with the visitor's access token.
    const session = await ensureAnonymousSession();
    if (!session) {
        throw new Error("No active anonymous session.");
    }

    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {}),
        "Authorization": `Bearer ${session.access_token}`
    };

    const response = await fetch(path, { ...options, headers });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        const message = result.message || "Request failed.";
        const err = new Error(message);
        err.status = response.status;
        err.result = result;
        throw err;
    }

    return result;
}

function escapeHtml(value) {
    // Small safety helper when we insert text into the page.
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function showNavMessage(text, isError) {
    const el = document.getElementById("visitorId");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("text-warning", !!isError);
    el.classList.toggle("text-light", !isError);
}

function renderVisitorNav(profile) {
    const el = document.getElementById("visitorId");
    if (!el || !profile) return;

    // Show both nickname and public ID so the visitor knows who they are.
    el.innerHTML = `
        <a class="nav-profile-link text-light text-decoration-none" href="/profile.html?id=${encodeURIComponent(profile.public_id)}">
            <span class="nav-nickname">${escapeHtml(profile.display_name)}</span>
            <span class="nav-public-id text-white-50">(${escapeHtml(profile.public_id)})</span>
        </a>
    `;

    // If the page has a "My Profile" button, point it at the real profile.
    const myProfileLink = document.getElementById("myProfileLink");
    if (myProfileLink) {
        myProfileLink.href = `/profile.html?id=${encodeURIComponent(profile.public_id)}`;
    }
}

async function loadOrCreateMyProfile() {
    // POST /api/users/profile is "get or create" on the backend.
    const result = await authFetch("/api/users/profile", { method: "POST" });
    return result.profile;
}

let visitorInitPromise = null;

async function initializeVisitor() {
    // If initialization is already running/finished, reuse it.
    if (visitorInitPromise) return visitorInitPromise;

    visitorInitPromise = (async () => {
        try {
            showNavMessage("Loading visitor...", false);
            await ensureAnonymousSession();
            const profile = await loadOrCreateMyProfile();
            renderVisitorNav(profile);
            return profile;
        } catch (error) {
            console.error("Visitor initialization failed:", error);
            showNavMessage("Could not load visitor", true);
            // Allow a future retry if initialization failed.
            visitorInitPromise = null;
            return null;
        }
    })();

    return visitorInitPromise;
}

// Expose helpers for other pages (like profile.html).
window.AppAuth = {
    ensureAnonymousSession,
    authFetch,
    escapeHtml,
    initializeVisitor,
    renderVisitorNav,
    loadOrCreateMyProfile
};

// Auto-run on pages that have the navbar placeholder.
function onReady(fn) {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", fn);
    } else {
        fn();
    }
}

onReady(() => {
    if (document.getElementById("visitorId")) {
        initializeVisitor();
    }
});
