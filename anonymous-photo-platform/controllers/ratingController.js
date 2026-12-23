const { createClient } = require("@supabase/supabase-js");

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

function parseScore(value) {
    const score = Number(value);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
        return null;
    }
    return score;
}

// Accept both "score" and "rating" from concurrent frontend/backend edits.
function getSubmittedScore(body) {
    return parseScore(body?.score ?? body?.rating);
}

function summaryResponse(summary) {
    return {
        average: summary.average,
        count: summary.count,
        myScore: summary.myScore,
        average_rating: summary.average,
        rating_count: summary.count,
        my_rating: summary.myScore
    };
}

function roundAverage(value) {
    if (value === null || value === undefined) return null;
    return Math.round(value * 10) / 10;
}

// Attach the failing step + Supabase error details so local debugging is exact.
function dbError(step, error) {
    const wrapped = new Error(error?.message || "Database request failed");
    wrapped.step = step;
    wrapped.code = error?.code || null;
    wrapped.details = error?.details || null;
    wrapped.hint = error?.hint || null;
    console.error(`[ratings:${step}]`, {
        code: wrapped.code,
        message: wrapped.message,
        details: wrapped.details,
        hint: wrapped.hint
    });
    return wrapped;
}

function errorDiagnostics(error) {
    if (!error?.step) return undefined;
    return {
        step: error.step,
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint
    };
}

function isPolicyRejection(error) {
    // RLS denials arrive as SQLSTATE 42501 (or a row-level security message).
    return error?.code === "42501" ||
        /row-level security|violates row-level security policy/i.test(error?.message || "");
}

async function getPhotoById(userSupabase, photoId) {
    const { data, error } = await userSupabase
        .from("photos")
        .select("id, user_id")
        .eq("id", photoId)
        .maybeSingle();
    if (error) throw dbError("select-photo", error);
    return data;
}

async function getProfileByPublicId(userSupabase, publicId) {
    const { data, error } = await userSupabase
        .from("profiles")
        .select("id, public_id, display_name")
        .eq("public_id", publicId)
        .maybeSingle();
    if (error) throw dbError("select-profile", error);
    return data;
}

async function getRatingSummary(userSupabase, { photoId = null, profileId = null, raterId }) {
    let query = userSupabase
        .from("ratings")
        .select("score, rater_id");

    if (photoId) query = query.eq("photo_id", photoId).is("target_profile_id", null);
    if (profileId) query = query.eq("target_profile_id", profileId).is("photo_id", null);

    const { data, error } = await query;
    if (error) throw dbError("select-ratings-summary", error);

    const rows = data || [];
    const count = rows.length;
    const total = rows.reduce((sum, row) => sum + Number(row.score || 0), 0);
    const average = count > 0 ? roundAverage(total / count) : null;
    const mine = rows.find((row) => row.rater_id === raterId);

    return {
        average,
        count,
        myScore: mine ? Number(mine.score) : null
    };
}

async function upsertRating(userSupabase, { raterId, photoId = null, profileId = null, score }) {
    // Look for an existing rating by this same visitor for this same target.
    let findQuery = userSupabase
        .from("ratings")
        .select("id, rater_id")
        .eq("rater_id", raterId);

    if (photoId) findQuery = findQuery.eq("photo_id", photoId).is("target_profile_id", null);
    if (profileId) findQuery = findQuery.eq("target_profile_id", profileId).is("photo_id", null);

    const { data: existing, error: findError } = await findQuery.maybeSingle();
    if (findError) throw dbError("select-existing-rating", findError);

    if (existing) {
        // Only update score/updated_at. Never change target IDs or owner.
        const { error: updateError } = await userSupabase
            .from("ratings")
            .update({
                score,
                updated_at: new Date().toISOString()
            })
            .eq("id", existing.id)
            .eq("rater_id", raterId);

        if (updateError) throw dbError("update-rating", updateError);
        return;
    }

    const payload = {
        rater_id: raterId,
        score,
        photo_id: photoId,
        target_profile_id: profileId
    };

    const { error: insertError } = await userSupabase
        .from("ratings")
        .insert(payload);

    if (insertError) throw dbError("insert-rating", insertError);
}

async function getPhotoRatingSummary(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const photoId = String(req.params.photoId || "").trim();

        const photo = await getPhotoById(userSupabase, photoId);
        if (!photo) {
            return res.status(404).json({ success: false, message: "Photo not found." });
        }

        const summary = await getRatingSummary(userSupabase, { photoId, raterId: req.user.id });
        return res.json({ success: true, ...summaryResponse(summary) });
    } catch (error) {
        console.error("Get photo rating summary error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load photo rating.",
            diagnostic: errorDiagnostics(error)
        });
    }
}

async function ratePhoto(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const photoId = String(req.params.photoId || "").trim();
        const score = getSubmittedScore(req.body);

        if (!score) {
            return res.status(400).json({ success: false, message: "Rating must be a whole number from 1 to 5." });
        }

        const photo = await getPhotoById(userSupabase, photoId);
        if (!photo) {
            return res.status(404).json({ success: false, message: "Photo not found." });
        }

        await upsertRating(userSupabase, {
            raterId: req.user.id,
            photoId,
            score
        });

        const summary = await getRatingSummary(userSupabase, { photoId, raterId: req.user.id });
        return res.json({ success: true, message: "Rating saved.", ...summary });
    } catch (error) {
        console.error("Rate photo error:", error);
        // RLS blocks self-rating on photos; return a clear 403 instead of a generic 500.
        if (isPolicyRejection(error)) {
            return res.status(403).json({
                success: false,
                message: "You cannot rate your own photo.",
                diagnostic: errorDiagnostics(error)
            });
        }
        return res.status(500).json({
            success: false,
            message: "Could not save photo rating.",
            diagnostic: errorDiagnostics(error)
        });
    }
}

async function getProfileRatingSummary(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const publicId = String(req.params.publicId || "").trim().toUpperCase();

        const profile = await getProfileByPublicId(userSupabase, publicId);
        if (!profile) {
            return res.status(404).json({ success: false, message: "Profile not found." });
        }

        const summary = await getRatingSummary(userSupabase, { profileId: profile.id, raterId: req.user.id });
        return res.json({
            success: true,
            ...summaryResponse(summary),
            isOwnProfile: profile.id === req.user.id
        });
    } catch (error) {
        console.error("Get profile rating summary error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load profile feedback.",
            diagnostic: errorDiagnostics(error)
        });
    }
}

async function rateProfile(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const publicId = String(req.params.publicId || "").trim().toUpperCase();
        const score = getSubmittedScore(req.body);

        if (!score) {
            return res.status(400).json({ success: false, message: "Rating must be a whole number from 1 to 5." });
        }

        const profile = await getProfileByPublicId(userSupabase, publicId);
        if (!profile) {
            return res.status(404).json({ success: false, message: "Profile not found." });
        }

        // Prevent self-rating (server-side). RLS should also enforce this.
        if (profile.id === req.user.id) {
            return res.status(403).json({
                success: false,
                message: "You cannot rate your own profile."
            });
        }

        await upsertRating(userSupabase, {
            raterId: req.user.id,
            profileId: profile.id,
            score
        });

        const summary = await getRatingSummary(userSupabase, { profileId: profile.id, raterId: req.user.id });
        return res.json({
            success: true,
            message: "Feedback saved.",
            ...summaryResponse(summary),
            isOwnProfile: false
        });
    } catch (error) {
        console.error("Rate profile error:", error);
        if (isPolicyRejection(error)) {
            return res.status(403).json({
                success: false,
                message: "You cannot rate your own profile.",
                diagnostic: errorDiagnostics(error)
            });
        }
        return res.status(500).json({
            success: false,
            message: "Could not save profile feedback.",
            diagnostic: errorDiagnostics(error)
        });
    }
}

// Compatibility aliases so both route styles work if another agent edits routes.
const listPhotoRating = getPhotoRatingSummary;
const listProfileRating = getProfileRatingSummary;

module.exports = {
    getPhotoRatingSummary,
    ratePhoto,
    getProfileRatingSummary,
    rateProfile,
    listPhotoRating,
    listProfileRating
};
