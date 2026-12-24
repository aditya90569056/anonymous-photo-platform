const THEME_STORAGE_KEY = "ratemymate-theme";

function preferredTheme() {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme) {
    const selected = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = selected;
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
        button.setAttribute("aria-pressed", String(selected === "dark"));
        button.setAttribute("aria-label", `Switch to ${selected === "dark" ? "light" : "dark"} theme`);
        button.title = `Switch to ${selected === "dark" ? "light" : "dark"} theme`;
        const label = button.querySelector("[data-theme-label]");
        if (label) label.textContent = selected === "dark" ? "Light" : "Dark";
    });
}

applyTheme(preferredTheme());

document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme-toggle]");
    if (!button) return;
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    applyTheme(nextTheme);
});

document.addEventListener("DOMContentLoaded", () => applyTheme(document.documentElement.dataset.theme));
