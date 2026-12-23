function showReportMessage(message, type) {
    const el = document.getElementById("reportMessage");
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hideReportMessage() {
    const el = document.getElementById("reportMessage");
    el.classList.add("d-none");
    el.textContent = "";
}

function formatDate(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString();
}

function renderMyReports(reports) {
    const container = document.getElementById("myReportsList");

    if (!reports || reports.length === 0) {
        container.innerHTML = '<p class="mb-0">You have not submitted any reports yet.</p>';
        return;
    }

    container.innerHTML = `
        <div class="list-group list-group-flush">
            ${reports.map((report) => `
                <div class="list-group-item">
                    <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                            <strong>${window.AppAuth.escapeHtml(report.target_type)}</strong>
                            <span class="badge status-${window.AppAuth.escapeHtml(report.status)} ms-2">${window.AppAuth.escapeHtml(report.status)}</span>
                            <div class="small text-secondary">
                                ${window.AppAuth.escapeHtml(report.reason)} &middot; ${window.AppAuth.escapeHtml(formatDate(report.created_at))}
                            </div>
                            ${report.details ? `<div class="small mt-1">${window.AppAuth.escapeHtml(report.details)}</div>` : ""}
                        </div>
                    </div>
                </div>
            `).join("")}
        </div>
    `;
}

async function loadMyReports() {
    const container = document.getElementById("myReportsList");
    try {
        const result = await window.AppAuth.authFetch("/api/reports/mine", { method: "GET" });
        renderMyReports(result.reports || []);
    } catch (error) {
        console.error("Load reports failed:", error);
        container.textContent = error.message || "Could not load your reports.";
    }
}

async function handleSubmit(event) {
    event.preventDefault();
    hideReportMessage();

    const targetType = document.getElementById("targetType").value;
    const targetId = document.getElementById("targetId").value.trim();
    const reason = document.getElementById("reason").value;
    const details = document.getElementById("details").value.trim();
    const button = document.getElementById("submitReportBtn");

    if (!targetId) {
        showReportMessage("Enter the target ID or public ID.", "warning");
        return;
    }

    button.disabled = true;
    try {
        const result = await window.AppAuth.authFetch("/api/reports", {
            method: "POST",
            body: JSON.stringify({ targetType, targetId, reason, details })
        });
        showReportMessage(result.message || "Report submitted.", "success");
        document.getElementById("details").value = "";
        await loadMyReports();
    } catch (error) {
        console.error("Submit report failed:", error);
        showReportMessage(error.message || "Could not submit report.", "danger");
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

    // Allow linking straight from a photo/comment/profile: /report.html?type=photo&id=...
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    const id = params.get("id");
    if (["photo", "comment", "profile"].includes(type)) {
        document.getElementById("targetType").value = type;
    }
    if (id) {
        document.getElementById("targetId").value = id;
    }

    document.getElementById("reportForm").addEventListener("submit", handleSubmit);
    await loadMyReports();
});
