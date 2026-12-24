// Shared responsive navigation rendered consistently on every page.
// Preserves #visitorId and #myProfileLink used by /js/auth.js.

(function () {
    const NAV_ITEMS = [
        { key: "feed", href: "/", label: "Feed", variant: "outline" },
        { key: "explore", href: "/explore.html", label: "Explore", variant: "outline" },
        { key: "leaderboard", href: "/leaderboard.html", label: "Leaderboards", variant: "outline" },
        { key: "search", href: "/search.html", label: "Search", variant: "outline" },
        { key: "profile", href: "/profile.html", label: "My Profile", variant: "outline", id: "myProfileLink" },
        { key: "upload", href: "/upload.html", label: "Upload", variant: "primary" }
    ];

    function activeNavKey(pathname) {
        const path = pathname.replace(/\/+$/, "") || "/";
        if (path === "/index.html" || path === "/") return "feed";
        if (path === "/explore.html") return "explore";
        if (path === "/leaderboard.html") return "leaderboard";
        if (path === "/search.html") return "search";
        if (path === "/profile.html") return "profile";
        if (path === "/upload.html") return "upload";
        if (path === "/report.html") return "report";
        return "";
    }

    function renderSharedNav() {
        const mount = document.getElementById("siteNav");
        if (!mount) return;

        const active = activeNavKey(window.location.pathname);
        const links = NAV_ITEMS.map((item) => {
            const isActive = item.key === active ? " active-nav" : "";
            const ariaCurrent = item.key === active ? ' aria-current="page"' : "";
            const idAttr = item.id ? ` id="${item.id}"` : "";
            const variant = item.variant === "primary" ? "btn-primary" : "btn-outline-light";
            return `<a${idAttr} href="${item.href}" class="btn btn-sm ${variant} nav-action${isActive}" data-nav="${item.key}"${ariaCurrent}>${item.label}</a>`;
        }).join("");

        mount.innerHTML = `
            <nav class="navbar navbar-expand-lg navbar-dark bg-dark" aria-label="Main navigation">
                <div class="container">
                    <a class="navbar-brand" href="/">RateMyMate</a>
                    <button class="navbar-toggler" type="button" data-bs-toggle="collapse"
                        data-bs-target="#siteNavCollapse" aria-controls="siteNavCollapse"
                        aria-expanded="false" aria-label="Toggle navigation">
                        <span class="navbar-toggler-icon"></span>
                    </button>
                    <div class="collapse navbar-collapse" id="siteNavCollapse">
                        <div class="nav-links ms-lg-auto">
                            <span id="visitorId" class="text-light small">Loading visitor...</span>
                            ${links}
                            <div class="nav-notifications">
                                <button type="button" id="notificationsBtn" class="notification-bell"
                                    aria-label="Notifications (coming soon)" aria-expanded="false"
                                    aria-controls="notificationsPanel" title="Notifications (coming soon)">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
                                        stroke="currentColor" stroke-width="2" stroke-linecap="round"
                                        stroke-linejoin="round" aria-hidden="true">
                                        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path>
                                        <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                                    </svg>
                                </button>
                                <div id="notificationsPanel" class="notifications-panel d-none"
                                    role="dialog" aria-label="Notifications">
                                    <div class="notifications-panel-head">
                                        <strong>Notifications</strong>
                                        <span class="notifications-pill">Coming soon</span>
                                    </div>
                                    <p class="notifications-panel-body">Alerts for ratings and comments will appear here after the database schema and row-level access policies are reviewed.</p>
                                </div>
                            </div>
                            <button type="button" class="theme-toggle" data-theme-toggle
                                aria-pressed="false" aria-label="Switch to light theme"
                                title="Switch to light theme">
                                <span aria-hidden="true">◐</span>
                                <span data-theme-label>Dark</span>
                            </button>
                        </div>
                    </div>
                </div>
            </nav>
        `;
    }

    renderSharedNav();
})();
