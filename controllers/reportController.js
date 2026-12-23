const { createClient } = require("@supabase/supabase-js");

const ALLOWED_TYPES = new Set(["photo", "comment", "profile"]);
const ALLOWED_REASONS = new Set(["spam", "harassment", "inappropriate", "other"]);
const MAX_DETAILS = 1000;

function getUserSupabase(token) {
    // Forward the visitor's access token so RLS remains active.
    return createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_PUBLISHABLE_KEY,
        {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false, autoRefreshToken: false }
        }
    );
}

function getClient(req) {
    return getUserSupabase(req.accessToken || req.headers.authorization.split(" ")[1]);
}

function cleanDetails(value) {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") return null;
    // Strip control characters (except normal newlines/tabs), then trim.
    return value
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .trim();
}

// Verify the target exists and derive ONLY the single target ID column it needs.
// This keeps the database's exactly-one-target constraint satisfied.
async function resolveTarget(userSupabase, targetType, targetId) {
    if (targetType === "photo") {
        const { data, error } = await userSupabase
            .from("photos")
            .select("id")
            .eq("id", targetId)
            .maybeSingle();
        if (error) throw error;
        return data ? { photo_id: data.id } : null;
    }

    if (targetType === "comment") {
        const { data, error } = await userSupabase
            .from("comments")
            .select("id")
            .eq("id", targetId)
            .maybeSingle();
        if (error) throw error;
        return data ? { comment_id: data.id } : null;
    }

    const publicId = String(targetId || "").trim().toUpperCase();
    const { data, error } = await userSupabase
        .from("profiles")
        .select("id")
        .eq("public_id", publicId)
        .maybeSingle();
    if (error) throw error;
    return data ? { target_profile_id: data.id } : null;
}

async function createReport(req, res) {
    try {
        const userSupabase = getClient(req);
        const targetType = String(req.body?.targetType ?? req.body?.target_type ?? "")
            .trim()
            .toLowerCase();
        const targetId = String(req.body?.targetId ?? req.body?.target_id ?? "").trim();
        const reason = String(req.body?.reason ?? "").trim().toLowerCase();
        const details = cleanDetails(req.body?.details);

        if (!ALLOWED_TYPES.has(targetType)) {
            return res.status(400).json({
                success: false,
                message: "Report target must be a photo, comment, or profile."
            });
        }
        if (!targetId) {
            return res.status(400).json({
                success: false,
                message: "Missing report target."
            });
        }
        if (!ALLOWED_REASONS.has(reason)) {
            return res.status(400).json({
                success: false,
                message: "Please choose a valid report reason."
            });
        }
        if (details === null || details.length > MAX_DETAILS) {
            return res.status(400).json({
                success: false,
                message: `Details must be ${MAX_DETAILS} characters or less.`
            });
        }

        const target = await resolveTarget(userSupabase, targetType, targetId);
        if (!target) {
            return res.status(404).json({
                success: false,
                message: "Report target not found."
            });
        }

        // reporter_id always comes from the verified session; status defaults to 'open' in the DB.
        const payload = {
            reporter_id: req.user.id,
            target_type: targetType,
            reason,
            details: details || null,
            ...target
        };

        const { data, error } = await userSupabase
            .from("reports")
            .insert(payload)
            .select("id, target_type, reason, details, status, created_at")
            .single();

        if (error) {
            console.error("Insert report error:", error);
            return res.status(500).json({
                success: false,
                message: "Could not submit report."
            });
        }

        return res.status(201).json({
            success: true,
            message: "Report submitted. Thank you for helping keep the site safe.",
            report: data
        });
    } catch (error) {
        console.error("Create report error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not submit report."
        });
    }
}

async function listMyReports(req, res) {
    try {
        const userSupabase = getClient(req);
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        // RLS returns only reports where reporter_id = auth.uid().
        const { data, error } = await userSupabase
            .from("reports")
            .select("id, target_type, photo_id, comment_id, target_profile_id, reason, details, status, created_at")
            .order("created_at", { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;
        return res.json({ success: true, reports: data || [] });
    } catch (error) {
        console.error("List reports error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load your reports."
        });
    }
}

module.exports = { createReport, listMyReports };
