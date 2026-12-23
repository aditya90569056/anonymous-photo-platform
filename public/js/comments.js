// Reusable comment UI for photos and profiles.
// Depends on /js/auth.js (window.AppAuth) being loaded first.

const COMMENT_PAGE_SIZE = 10;

function reportLink(type, id) {
    return `/report.html?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
}

function escapeHtml(value) {
    return window.AppAuth.escapeHtml(value);
}

function formatDate(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString();
}

function commentHtml(comment) {
    const authorName = escapeHtml(comment.author?.display_name || "Unknown visitor");
    const publicId = escapeHtml(comment.author?.public_id || "");
    const profileLink = comment.author?.public_id
        ? `/profile.html?id=${encodeURIComponent(comment.author.public_id)}`
        : "#";

    const actions = `
        <div class="d-flex gap-2">
            ${comment.isMine ? `
                <button type="button" class="btn btn-link btn-sm p-0" data-edit-comment="${escapeHtml(comment.id)}">Edit</button>
                <button type="button" class="btn btn-link btn-sm p-0 text-danger" data-delete-comment="${escapeHtml(comment.id)}">Delete</button>
            ` : ""}
            <a href="${reportLink("comment", comment.id)}" class="btn btn-link btn-sm p-0 text-secondary" title="Report this comment">Report</a>
        </div>
    `;

    return `
        <div class="border-bottom py-3" data-comment-item="${escapeHtml(comment.id)}">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                <div class="small">
                    <strong>${authorName}</strong>
                    ${publicId ? `<span class="mono text-secondary">(${publicId})</span>` : ""}
                    <span class="text-secondary d-block" style="font-size:0.8em">${escapeHtml(formatDate(comment.created_at))}</span>
                </div>
                ${actions}
            </div>
            <div class="comment-body" style="white-space: pre-wrap;">${escapeHtml(comment.body)}</div>
        </div>
    `;
}

function mountComments(targetType, targetId, rootEl, options = {}) {
    const listEl = rootEl.querySelector("[data-comment-list]");
    const formEl = rootEl.querySelector("[data-comment-form]");
    const inputEl = rootEl.querySelector("[data-comment-input]");
    const statusEl = rootEl.querySelector("[data-comment-status]");
    const loadMoreBtn = rootEl.querySelector("[data-comment-load-more]");

    let offset = 0;
    let hasMore = false;
    let loading = false;
    let count = 0;

    function setStatus(text, isError) {
        if (!statusEl) return;
        statusEl.textContent = text || "";
        statusEl.classList.toggle("text-danger", !!isError);
    }

    function reportCount() {
        if (typeof options.onCountChange === "function") {
            options.onCountChange(count);
        }
    }

    function setCount(next) {
        count = Math.max(0, Number(next) || 0);
        reportCount();
    }

    function attachItemActions(comment) {
        const item = listEl.querySelector(`[data-comment-item="${CSS.escape(comment.id)}"]`);
        if (!item) return;

        const editBtn = item.querySelector("[data-edit-comment]");
        const deleteBtn = item.querySelector("[data-delete-comment]");
        const bodyEl = item.querySelector(".comment-body");

        if (editBtn) {
            editBtn.addEventListener("click", () => {
                const editor = document.createElement("div");
                editor.className = "mt-2";
                editor.innerHTML = `
                    <textarea class="form-control form-control-sm mb-2" rows="2" maxlength="500"></textarea>
                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-primary btn-sm" data-save-edit>Save</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" data-cancel-edit>Cancel</button>
                        <span class="small text-secondary align-self-center" data-edit-status></span>
                    </div>
                `;
                editor.querySelector("textarea").value = comment.body;
                bodyEl.replaceWith(editor);

                editor.querySelector("[data-cancel-edit]").addEventListener("click", () => load({ reset: true }));
                editor.querySelector("[data-save-edit]").addEventListener("click", async () => {
                    const nextBody = editor.querySelector("textarea").value.trim();
                    const editStatus = editor.querySelector("[data-edit-status]");
                    if (!nextBody) {
                        editStatus.textContent = "Comment cannot be empty.";
                        editStatus.classList.add("text-danger");
                        return;
                    }
                    editor.querySelector("[data-save-edit]").disabled = true;
                    editStatus.textContent = "Saving...";
                    editStatus.classList.remove("text-danger");

                    try {
                        await window.AppAuth.authFetch(`/api/comments/${encodeURIComponent(comment.id)}`, {
                            method: "PUT",
                            body: JSON.stringify({ body: nextBody })
                        });
                        await load({ reset: true });
                    } catch (error) {
                        console.error("Edit comment failed:", error);
                        editStatus.textContent = error.message || "Could not update comment.";
                        editStatus.classList.add("text-danger");
                        editor.querySelector("[data-save-edit]").disabled = false;
                    }
                });
            });
        }

        if (deleteBtn) {
            deleteBtn.addEventListener("click", async () => {
                if (!window.confirm("Delete this comment?")) return;
                deleteBtn.disabled = true;
                try {
                    await window.AppAuth.authFetch(`/api/comments/${encodeURIComponent(comment.id)}`, {
                        method: "DELETE"
                    });
                    setCount(count - 1);
                    await load({ reset: true });
                } catch (error) {
                    console.error("Delete comment failed:", error);
                    setStatus(error.message || "Could not delete comment.", true);
                    deleteBtn.disabled = false;
                }
            });
        }
    }

    function renderComments(comments, append) {
        if (!append) {
            listEl.innerHTML = "";
        }

        if (!append && comments.length === 0) {
            listEl.innerHTML = '<p class="text-secondary small mb-0">No comments yet.</p>';
            return;
        }

        comments.forEach((comment) => {
            listEl.insertAdjacentHTML("beforeend", commentHtml(comment));
            attachItemActions(comment);
        });
    }

    async function load({ reset = false } = {}) {
        if (loading) return;
        loading = true;

        if (reset) {
            offset = 0;
            setStatus("");
        }
        if (loadMoreBtn) loadMoreBtn.disabled = true;

        try {
            const result = await window.AppAuth.authFetch(
                `/api/comments/${targetType}/${encodeURIComponent(targetId)}?limit=${COMMENT_PAGE_SIZE}&offset=${offset}`,
                { method: "GET" }
            );

            const comments = result.comments || [];
            renderComments(comments, !reset);

            offset += comments.length;
            hasMore = !!result.pagination?.hasMore;
            if (loadMoreBtn) {
                loadMoreBtn.classList.toggle("d-none", !hasMore);
            }

            // Keep the count badge in sync with the exact server count.
            if (reset) {
                setCount(result.total_count ?? comments.length);
            }
        } catch (error) {
            console.error("Load comments failed:", error);
            setStatus(error.message || "Could not load comments.", true);
        } finally {
            loading = false;
            if (loadMoreBtn) {
                loadMoreBtn.disabled = false;
                loadMoreBtn.textContent = "Load more comments";
            }
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        const body = inputEl.value.trim();
        setStatus("");

        if (!body || body.length > 500) {
            setStatus("Comment must be between 1 and 500 characters.", true);
            return;
        }

        const submitBtn = formEl.querySelector("button[type='submit']");
        submitBtn.disabled = true;

        try {
            const result = await window.AppAuth.authFetch(
                `/api/comments/${targetType}/${encodeURIComponent(targetId)}`,
                {
                    method: "POST",
                    body: JSON.stringify({ body })
                }
            );
            inputEl.value = "";
            setCount(count + 1);
            await load({ reset: true });
        } catch (error) {
            console.error("Post comment failed:", error);
            setStatus(error.message || "Could not post comment.", true);
        } finally {
            submitBtn.disabled = false;
        }
    }

    if (formEl) {
        formEl.addEventListener("submit", handleSubmit);
    }
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener("click", () => load({ reset: false }));
    }

    load({ reset: true });

    return {
        reload: () => load({ reset: true }),
        setCount
    };
}

window.AppComments = { mountComments };
