const { createClient } = require("@supabase/supabase-js");

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const MAX_CAPTION_LENGTH = 200;

function getUserSupabase(token) {
    return createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_PUBLISHABLE_KEY,
        {
            global: {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            },
            auth: {
                persistSession: false,
                autoRefreshToken: false
            }
        }
    );
}

function normalizeCaption(caption) {
    if (typeof caption !== "string") return "";
    return caption.trim();
}

function getExtension(storagePath) {
    const match = String(storagePath || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return match ? match[1] : "";
}

function isAllowedStoragePath(storagePath, userId) {
    // The file must live inside the current user's folder: "<userId>/filename.ext"
    // This prevents one user from claiming another user's file.
    if (typeof storagePath !== "string") return false;
    if (!storagePath.startsWith(`${userId}/`)) return false;
    if (storagePath.includes("..") || storagePath.includes("\\")) return false;

    const ext = getExtension(storagePath);
    return ALLOWED_EXTENSIONS.has(ext);
}

async function createPhotoRecord(req, res) {
    try {
        const userId = req.user.id;
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        const storagePath = String(req.body.storage_path || "").trim();
        const caption = normalizeCaption(req.body.caption);

        if (!isAllowedStoragePath(storagePath, userId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid photo path. Please upload a JPG, PNG, or WebP file."
            });
        }

        if (caption.length > MAX_CAPTION_LENGTH) {
            return res.status(400).json({
                success: false,
                message: `Caption must be ${MAX_CAPTION_LENGTH} characters or less.`
            });
        }

        // Save the photo record in the database. RLS should also enforce ownership.
        const { data: photo, error } = await userSupabase
            .from("photos")
            .insert({
                user_id: userId,
                storage_path: storagePath,
                caption: caption || null
            })
            .select("id, user_id, storage_path, caption, created_at")
            .single();

        if (error) throw error;

        return res.status(201).json({
            success: true,
            message: "Photo saved.",
            photo
        });
    } catch (error) {
        console.error("Create photo record error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not save photo record."
        });
    }
}

async function listMyPhotos(req, res) {
    try {
        const userId = req.user.id;
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        const { data: photos, error } = await userSupabase
            .from("photos")
            .select("id, user_id, storage_path, caption, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(50);

        if (error) throw error;

        return res.json({ success: true, photos: photos || [] });
    } catch (error) {
        console.error("List my photos error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load your photos."
        });
    }
}

async function deleteMyPhoto(req, res) {
    try {
        const userId = req.user.id;
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const photoId = String(req.params.id || "").trim();

        if (!photoId) {
            return res.status(400).json({ success: false, message: "Missing photo id." });
        }

        // First read the photo so we know the storage path and confirm ownership.
        const { data: photo, error: fetchError } = await userSupabase
            .from("photos")
            .select("id, user_id, storage_path")
            .eq("id", photoId)
            .maybeSingle();

        if (fetchError) throw fetchError;

        if (!photo) {
            return res.status(404).json({ success: false, message: "Photo not found." });
        }

        if (photo.user_id !== userId) {
            return res.status(403).json({ success: false, message: "You can only delete your own photos." });
        }

        // Remove the file from Storage first is nice, but either order has tradeoffs.
        // We try storage delete, then DB delete. Storage policies should also restrict this.
        const { error: storageError } = await userSupabase.storage
            .from("photos")
            .remove([photo.storage_path]);

        if (storageError) {
            console.error("Storage delete error:", storageError);
            // Continue to try DB delete only if storage failure is not a hard permission issue?
            // Safer to stop and report.
            return res.status(500).json({
                success: false,
                message: "Could not delete the photo file from storage."
            });
        }

        const { error: deleteError } = await userSupabase
            .from("photos")
            .delete()
            .eq("id", photoId)
            .eq("user_id", userId);

        if (deleteError) throw deleteError;

        return res.json({ success: true, message: "Photo deleted." });
    } catch (error) {
        console.error("Delete photo error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not delete photo."
        });
    }
}

module.exports = {
    createPhotoRecord,
    listMyPhotos,
    deleteMyPhoto,
    listPhotosByPublicProfile,
    listPublicFeed
};

async function listPhotosByPublicProfile(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const publicId = String(req.params.publicId || "").trim().toUpperCase();

        if (!/^RM-\d{4,8}$/i.test(publicId)) {
            return res.status(400).json({ success: false, message: "Invalid public ID format." });
        }

        const { data: profile, error: profileError } = await userSupabase
            .from("profiles")
            .select("id, public_id, display_name")
            .eq("public_id", publicId)
            .maybeSingle();

        if (profileError) throw profileError;
        if (!profile) {
            return res.status(404).json({ success: false, message: "Profile not found." });
        }

        const { data: photos, error: photosError } = await userSupabase
            .from("photos")
            .select("id, storage_path, caption, created_at")
            .eq("user_id", profile.id)
            .order("created_at", { ascending: false })
            .limit(30);

        if (photosError) throw photosError;

        return res.json({
            success: true,
            profile: { public_id: profile.public_id, display_name: profile.display_name },
            photos: photos || []
        });
    } catch (error) {
        console.error("List photos by profile error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load photos for this profile."
        });
    }
}

async function listPublicFeed(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 30);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        const { data: photos, error: photosError } = await userSupabase
            .from("photos")
            .select("id, user_id, storage_path, caption, created_at")
            .order("created_at", { ascending: false })
            .range(offset, offset + limit - 1);

        if (photosError) throw photosError;

        const rows = photos || [];
        const userIds = [...new Set(rows.map((p) => p.user_id).filter(Boolean))];
        const photoIds = rows.map((p) => p.id).filter(Boolean);

        let profilesById = {};
        if (userIds.length > 0) {
            const { data: profiles, error: profilesError } = await userSupabase
                .from("profiles")
                .select("id, public_id, display_name")
                .in("id", userIds);

            if (profilesError) throw profilesError;
            (profiles || []).forEach((p) => {
                profilesById[p.id] = p;
            });
        }

        // Load rating summaries for the photos on this page.
        const ratingSummaryByPhoto = {};
        if (photoIds.length > 0) {
            const { data: ratingRows, error: ratingsError } = await userSupabase
                .from("ratings")
                .select("photo_id, score, rater_id")
                .in("photo_id", photoIds)
                .is("target_profile_id", null);

            if (ratingsError) throw ratingsError;

            (ratingRows || []).forEach((row) => {
                const key = row.photo_id;
                if (!ratingSummaryByPhoto[key]) {
                    ratingSummaryByPhoto[key] = { total: 0, count: 0, myScore: null };
                }
                ratingSummaryByPhoto[key].total += Number(row.score || 0);
                ratingSummaryByPhoto[key].count += 1;
                if (row.rater_id === req.user.id) {
                    ratingSummaryByPhoto[key].myScore = Number(row.score);
                }
            });
        }

        // Load comment counts for the photos on this page.
        const commentCountByPhoto = {};
        if (photoIds.length > 0) {
            const { data: commentRows, error: commentsError } = await userSupabase
                .from("comments")
                .select("photo_id")
                .in("photo_id", photoIds)
                .is("target_profile_id", null);

            if (commentsError) throw commentsError;
            (commentRows || []).forEach((row) => {
                commentCountByPhoto[row.photo_id] = (commentCountByPhoto[row.photo_id] || 0) + 1;
            });
        }

        const items = rows.map((photo) => {
            const profile = profilesById[photo.user_id] || {};
            const rating = ratingSummaryByPhoto[photo.id] || { total: 0, count: 0, myScore: null };
            const average = rating.count > 0 ? Math.round((rating.total / rating.count) * 10) / 10 : null;

            return {
                id: photo.id,
                storage_path: photo.storage_path,
                caption: photo.caption,
                created_at: photo.created_at,
                author: {
                    public_id: profile.public_id || null,
                    display_name: profile.display_name || "Unknown visitor"
                },
                average_rating: average,
                rating_count: rating.count,
                my_rating: rating.myScore,
                comment_count: commentCountByPhoto[photo.id] || 0
            };
        });

        return res.json({
            success: true,
            photos: items,
            pagination: {
                limit,
                offset,
                hasMore: rows.length === limit
            }
        });
    } catch (error) {
        console.error("List public feed error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load the photo feed."
        });
    }
}
