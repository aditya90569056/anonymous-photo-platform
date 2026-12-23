const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES = new Map([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"]
]);

function showUploadMessage(message, type) {
    const el = document.getElementById("uploadMessage");
    el.className = `alert alert-${type}`;
    el.textContent = message;
    el.classList.remove("d-none");
}

function hideUploadMessage() {
    const el = document.getElementById("uploadMessage");
    el.classList.add("d-none");
    el.textContent = "";
}

function setProgress(percent, text) {
    const wrap = document.getElementById("progressWrap");
    const bar = document.getElementById("progressBar");
    const label = document.getElementById("progressText");
    wrap.classList.remove("d-none");
    const safe = Math.max(0, Math.min(100, percent));
    bar.dataset.progress = String(safe);
    bar.textContent = `${safe}%`;
    label.textContent = text || "";
}

function resetProgress() {
    const wrap = document.getElementById("progressWrap");
    const bar = document.getElementById("progressBar");
    const label = document.getElementById("progressText");
    bar.dataset.progress = "0";
    bar.textContent = "0%";
    label.textContent = "";
    wrap.classList.add("d-none");
}

function randomId() {
    if (window.crypto && window.crypto.randomUUID) {
        return window.crypto.randomUUID();
    }
    return String(Date.now()) + "-" + Math.random().toString(16).slice(2);
}

function getExtensionForFile(file) {
    return ALLOWED_TYPES.get(file.type) || "";
}

function validateFile(file) {
    if (!file) {
        return "Please choose a photo to upload.";
    }
    if (!ALLOWED_TYPES.has(file.type)) {
        return "Only JPEG, PNG, and WebP images are allowed.";
    }
    if (file.size > MAX_FILE_SIZE) {
        return "This file is too large. The maximum size is 5 MB.";
    }
    return "";
}

function photoPublicUrl(storagePath) {
    const { data } = supabaseClient.storage.from("photos").getPublicUrl(storagePath);
    return data.publicUrl;
}

function escapeHtml(value) {
    return window.AppAuth.escapeHtml(value);
}

function renderMyPhotos(photos) {
    const container = document.getElementById("myPhotosList");

    if (!photos || photos.length === 0) {
        container.innerHTML = '<div class="text-secondary">You have not uploaded any photos yet.</div>';
        return;
    }

    container.innerHTML = photos.map((photo) => {
        const url = photoPublicUrl(photo.storage_path);
        const caption = photo.caption ? escapeHtml(photo.caption) : '<span class="text-secondary">No caption</span>';
        const created = new Date(photo.created_at).toLocaleString();

        return `
            <div class="col-md-6">
                <div class="card h-100 border-0 shadow-sm">
                    <img src="${url}" class="card-img-top photo-thumb" alt="Uploaded photo">
                    <div class="card-body">
                        <p class="card-text mb-2">${caption}</p>
                        <p class="card-text small text-secondary mb-3">Uploaded: ${escapeHtml(created)}</p>
                        <button class="btn btn-outline-danger btn-sm" data-delete-photo="${escapeHtml(photo.id)}">Delete</button>
                    </div>
                </div>
            </div>
        `;
    }).join("");

    container.querySelectorAll("[data-delete-photo]").forEach((button) => {
        button.addEventListener("click", async () => {
            const photoId = button.getAttribute("data-delete-photo");
            await deletePhoto(photoId, button);
        });
    });
}

async function loadMyPhotos() {
    const container = document.getElementById("myPhotosList");
    container.innerHTML = '<div class="text-secondary">Loading your photos...</div>';

    try {
        const result = await window.AppAuth.authFetch("/api/photos/mine", { method: "GET" });
        renderMyPhotos(result.photos || []);
    } catch (error) {
        console.error("Load my photos failed:", error);
        container.innerHTML = '<div class="text-danger">Could not load your photos.</div>';
    }
}

async function deletePhoto(photoId, button) {
    const ok = window.confirm("Delete this photo? This cannot be undone.");
    if (!ok) return;

    button.disabled = true;
    button.textContent = "Deleting...";

    try {
        await window.AppAuth.authFetch(`/api/photos/${encodeURIComponent(photoId)}`, {
            method: "DELETE"
        });
        showUploadMessage("Photo deleted.", "success");
        await loadMyPhotos();
    } catch (error) {
        console.error("Delete failed:", error);
        showUploadMessage(error.message || "Could not delete photo.", "danger");
        button.disabled = false;
        button.textContent = "Delete";
    }
}

async function handleUpload(event) {
    event.preventDefault();
    hideUploadMessage();

    const fileInput = document.getElementById("photoInput");
    const captionInput = document.getElementById("captionInput");
    const uploadBtn = document.getElementById("uploadBtn");
    const file = fileInput.files[0];

    const validationError = validateFile(file);
    if (validationError) {
        showUploadMessage(validationError, "warning");
        return;
    }

    const caption = captionInput.value.trim();
    if (caption.length > 200) {
        showUploadMessage("Caption must be 200 characters or less.", "warning");
        return;
    }

    uploadBtn.disabled = true;

    try {
        // Make sure we have a valid anonymous session.
        const session = await window.AppAuth.ensureAnonymousSession();
        const userId = session.user.id;
        const ext = getExtensionForFile(file);
        const storagePath = `${userId}/${Date.now()}-${randomId()}.${ext}`;

        setProgress(10, "Uploading file to storage...");

        // Upload the actual file bytes to the Supabase Storage bucket named "photos".
        const { error: uploadError } = await supabaseClient
            .storage
            .from("photos")
            .upload(storagePath, file, {
                cacheControl: "3600",
                upsert: false,
                contentType: file.type
            });

        if (uploadError) {
            throw uploadError;
        }

        setProgress(70, "File uploaded. Saving photo record...");

        // Save the database record through our backend (server validates path/caption/owner).
        try {
            await window.AppAuth.authFetch("/api/photos", {
                method: "POST",
                body: JSON.stringify({
                    storage_path: storagePath,
                    caption: caption
                })
            });
        } catch (dbError) {
            // If DB save fails, try to remove the uploaded file so we don't leave orphans.
            await supabaseClient.storage.from("photos").remove([storagePath]);
            throw dbError;
        }

        setProgress(100, "Upload complete.");
        showUploadMessage("Photo uploaded successfully.", "success");
        document.getElementById("uploadForm").reset();
        await loadMyPhotos();
    } catch (error) {
        console.error("Upload failed:", error);
        showUploadMessage(error.message || "Could not upload photo.", "danger");
    } finally {
        uploadBtn.disabled = false;
        setTimeout(resetProgress, 1200);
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
    await loadMyPhotos();

    document.getElementById("uploadForm").addEventListener("submit", handleUpload);
    document.getElementById("refreshPhotosBtn").addEventListener("click", loadMyPhotos);
});
