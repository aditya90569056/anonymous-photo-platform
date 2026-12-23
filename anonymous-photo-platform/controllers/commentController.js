const { createClient } = require("@supabase/supabase-js");

const MAX_BODY_LENGTH = 500;
const COMMENT_LIMIT = 20;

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

function getClient(req) {
    return getUserSupabase(req.accessToken || req.headers.authorization.split(" ")[1]);
}

function cleanBody(value) {
    if (typeof value !== "string") return "";
    // Remove control characters (except normal newlines/tabs), then trim.
    return value
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .trim();
}

function validateBody(value) {
    const body = cleanBody(value);
    if (body.length < 1) {
        return { ok: false, message: "Comment cannot be empty." };
    }
    if (body.length > MAX_BODY_LENGTH) {
        return { ok: false, message: `Comment must be ${MAX_BODY_LENGTH} characters or less.` };
    }
    return { ok: true, body };
}

function parsePaging(query) {
    const limit = Math.min(Math.max(parseInt(query.limit, 10) || COMMENT_LIMIT, 1), 50);
    const offset = Math.max(parseInt(query.offset, 10) || 0, 0);
    return { limit, offset };
}

async function enrichComments(userSupabase, rows, viewerId) {
    const authorIds = [...new Set((rows || []).map((r) => r.author_id).filter(Boolean))];
    const profilesById = {};

    if (authorIds.length > 0) {
        const { data: profiles, error } = await userSupabase
            .from("profiles")
            .select("id, public_id, display_name")
            .in("id", authorIds);

        if (error) throw error;
        (profiles || []).forEach((p) => {
            profilesById[p.id] = p;
        });
    }

    return (rows || []).map((row) => {
        const profile = profilesById[row.author_id] || {};
        return {
            id: row.id,
            body: row.body,
            created_at: row.created_at,
            photo_id: row.photo_id,
            target_profile_id: row.target_profile_id,
            isMine: row.author_id === viewerId,
            author: {
                public_id: profile.public_id || null,
                display_name: profile.display_name || "Unknown visitor"
            }
        };
    });
}

function targetFilter(targetType, targetId) {
    if (targetType === "photo") {
        return { photo_id: targetId, isNullProfile: true };
    }
    return { target_profile_id: targetId, isNullPhoto: true };
}

async function verifyTargetExists(userSupabase, targetType, targetId, publicId) {
    if (targetType === "photo") {
        const { data, error } = await userSupabase
            .from("photos")
            .select("id")
            .eq("id", targetId)
            .maybeSingle();
        if (error) throw error;
        return !!data;
    }

    const { data, error } = await userSupabase
        .from("profiles")
        .select("id")
        .eq("public_id", String(publicId || "").trim().toUpperCase())
        .maybeSingle();
    if (error) throw error;
    return data ? data.id : null;
}

async function listComments(req, res) {
    try {
        const userSupabase = getClient(req);
        const targetType = req.targetType;
        const targetId = req.params.targetId;
        const profileId = targetType === "profile"
            ? await verifyTargetExists(userSupabase, "profile", targetId, targetId)
            : null;

        if (targetType === "photo" && !(await verifyTargetExists(userSupabase, "photo", targetId))) {
            return res.status(404).json({ success: false, message: "Photo not found." });
        }
        if (targetType === "profile" && !profileId) {
            return res.status(404).json({ success: false, message: "Profile not found." });
        }

        const { limit, offset } = parsePaging(req.query);
        const filter = targetFilter(targetType, targetType === "profile" ? profileId : targetId);

        let query = userSupabase
            .from("comments")
            .select("id, author_id, photo_id, target_profile_id, body, created_at")
            .order("created_at", { ascending: true })
            .range(offset, offset + limit - 1);

        if (filter.photo_id) query = query.eq("photo_id", filter.photo_id);
        if (filter.target_profile_id) query = query.eq("target_profile_id", filter.target_profile_id);
        if (filter.isNullProfile) query = query.is("target_profile_id", null);
        if (filter.isNullPhoto) query = query.is("photo_id", null);

        const { data: rows, error } = await query;
        if (error) throw error;

        // Exact count for the comment badge (separate from the paginated rows).
        let countQuery = userSupabase
            .from("comments")
            .select("id", { count: "exact", head: true });
        if (filter.photo_id) countQuery = countQuery.eq("photo_id", filter.photo_id);
        if (filter.target_profile_id) countQuery = countQuery.eq("target_profile_id", filter.target_profile_id);
        if (filter.isNullProfile) countQuery = countQuery.is("target_profile_id", null);
        if (filter.isNullPhoto) countQuery = countQuery.is("photo_id", null);

        const { count: totalCount, error: countError } = await countQuery;
        if (countError) throw countError;

        const comments = await enrichComments(userSupabase, rows, req.user.id);

        return res.json({
            success: true,
            comments,
            total_count: totalCount ?? comments.length,
            pagination: {
                limit,
                offset,
                hasMore: (rows || []).length === limit
            }
        });
    } catch (error) {
        console.error("List comments error:", error);
        return res.status(500).json({ success: false, message: "Could not load comments." });
    }
}

async function createComment(req, res) {
    try {
        const userSupabase = getClient(req);
        const targetType = req.targetType;
        const targetId = req.params.targetId;
        const validation = validateBody(req.body.body);
        if (!validation.ok) {
            return res.status(400).json({ success: false, message: validation.message });
        }

        const profileId = targetType === "profile"
            ? await verifyTargetExists(userSupabase, "profile", targetId, targetId)
            : null;

        if (targetType === "photo" && !(await verifyTargetExists(userSupabase, "photo", targetId))) {
            return res.status(404).json({ success: false, message: "Photo not found." });
        }
        if (targetType === "profile" && !profileId) {
            return res.status(404).json({ success: false, message: "Profile not found." });
        }

        // Never trust author_id from the frontend; use the verified session user.
        const payload = {
            author_id: req.user.id,
            body: validation.body,
            photo_id: targetType === "photo" ? targetId : null,
            target_profile_id: targetType === "profile" ? profileId : null
        };

        const { data: inserted, error } = await userSupabase
            .from("comments")
            .insert(payload)
            .select("id, author_id, photo_id, target_profile_id, body, created_at")
            .single();

        if (error) throw error;

        const [comment] = await enrichComments(userSupabase, [inserted], req.user.id);
        return res.status(201).json({ success: true, message: "Comment posted.", comment });
    } catch (error) {
        console.error("Create comment error:", error);
        return res.status(500).json({ success: false, message: "Could not post comment." });
    }
}

async function getOwnedComment(req, res, userSupabase) {
    const commentId = String(req.params.id || "").trim();
    if (!commentId) {
        res.status(400).json({ success: false, message: "Missing comment id." });
        return null;
    }

    const { data: comment, error } = await userSupabase
        .from("comments")
        .select("id, author_id, photo_id, target_profile_id, body, created_at")
        .eq("id", commentId)
        .maybeSingle();

    if (error) throw error;
    if (!comment) {
        res.status(404).json({ success: false, message: "Comment not found." });
        return null;
    }
    if (comment.author_id !== req.user.id) {
        res.status(403).json({ success: false, message: "You can only edit or delete your own comments." });
        return null;
    }
    return comment;
}

async function updateMyComment(req, res) {
    try {
        const userSupabase = getClient(req);
        const comment = await getOwnedComment(req, res, userSupabase);
        if (!comment) return;

        const validation = validateBody(req.body.body);
        if (!validation.ok) {
            return res.status(400).json({ success: false, message: validation.message });
        }

        // Only update body. Never change author_id or target IDs.
        const { data: updated, error } = await userSupabase
            .from("comments")
            .update({ body: validation.body })
            .eq("id", comment.id)
            .eq("author_id", req.user.id)
            .select("id, author_id, photo_id, target_profile_id, body, created_at")
            .single();

        if (error) throw error;

        const [enriched] = await enrichComments(userSupabase, [updated], req.user.id);
        return res.json({ success: true, message: "Comment updated.", comment: enriched });
    } catch (error) {
        console.error("Update comment error:", error);
        return res.status(500).json({ success: false, message: "Could not update comment." });
    }
}

async function deleteMyComment(req, res) {
    try {
        const userSupabase = getClient(req);
        const comment = await getOwnedComment(req, res, userSupabase);
        if (!comment) return;

        const { error } = await userSupabase
            .from("comments")
            .delete()
            .eq("id", comment.id)
            .eq("author_id", req.user.id);

        if (error) throw error;

        return res.json({ success: true, message: "Comment deleted.", id: comment.id });
    } catch (error) {
        console.error("Delete comment error:", error);
        return res.status(500).json({ success: false, message: "Could not delete comment." });
    }
}

module.exports = {
    listComments,
    createComment,
    updateMyComment,
    deleteMyComment
};
