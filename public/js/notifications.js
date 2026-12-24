// V2.0 in-app notifications — UI placeholder only.
// Schema, RLS policies, triggers, and API contract are documented in
// docs/NOTIFICATIONS_ARCHITECTURE.md. DB-dependent behavior stays disabled
// until that design is reviewed and approved. No network requests are made here.

(function () {
    const CONFIG = Object.freeze({
        enabled: false
    });

    function init() {
        const button = document.getElementById("notificationsBtn");
        const panel = document.getElementById("notificationsPanel");
        if (!button || !panel) return;

        function setOpen(open) {
            button.setAttribute("aria-expanded", String(open));
            panel.classList.toggle("d-none", !open);
        }

        button.addEventListener("click", (event) => {
            event.stopPropagation();
            setOpen(button.getAttribute("aria-expanded") !== "true");
        });

        document.addEventListener("click", (event) => {
            if (!panel.contains(event.target) && !button.contains(event.target)) {
                setOpen(false);
            }
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") setOpen(false);
        });
    }

    // Future activation will add unread-count polling, list rendering, and
    // mark-as-read calls against /api/notifications behind CONFIG.enabled.
    window.AppNotifications = Object.freeze({
        enabled: CONFIG.enabled,
        init
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
