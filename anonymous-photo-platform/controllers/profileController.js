const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const MAX_ID_ATTEMPTS = 10;

function getUserSupabase(token) {
    // Create a Supabase client that acts as the current visitor.
    // This keeps Row Level Security (RLS) working as intended.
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

function generatePublicId() {
    // 6 digits = 900000 possible IDs (much safer than 4 digits).
    const number = crypto.randomInt(100000, 1000000);
    return `RM-${number}`;
}

function normalizeNickname(displayName) {
    if (typeof displayName !== "string") return "";
    return displayName.trim().replace(/\s+/g, " ");
}

function validateNickname(displayName) {
    const normalized = normalizeNickname(displayName);

    if (normalized.length < 2 || normalized.length > 30) {
        return {
            ok: false,
            message: "Nickname must be between 2 and 30 characters."
        };
    }

    // Allow letters, numbers, spaces, underscores, and hyphens.
    // This keeps names readable and avoids weird control characters.
    const allowed = /^[A-Za-z0-9 _-]+$/;
    if (!allowed.test(normalized)) {
        return {
            ok: false,
            message: "Nickname can use letters, numbers, spaces, underscores, and hyphens."
        };
    }

    return { ok: true, value: normalized };
}

function isUniqueViolation(error) {
    // PostgreSQL unique violation code.
    return error && error.code === "23505";
}

async function getOrCreateProfile(req, res) {
    try {
        const userId = req.user.id;
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        // 1) If the profile already exists, return it.
        const { data: existingProfile, error: fetchError } = await userSupabase
            .from("profiles")
            .select("id, public_id, display_name, created_at")
            .eq("id", userId)
            .maybeSingle();

        if (fetchError) throw fetchError;

        if (existingProfile) {
            return res.json({
                success: true,
                message: "Profile loaded",
                profile: existingProfile
            });
        }

        // 2) Otherwise create one. Retry if a generated public_id collides.
        for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
            const publicId = generatePublicId();
            const displayName = `Visitor-${publicId}`;

            const { data: createdProfile, error: insertError } = await userSupabase
                .from("profiles")
                .insert({
                    id: userId,
                    public_id: publicId,
                    display_name: displayName
                })
                .select("id, public_id, display_name, created_at")
                .single();

            if (!insertError) {
                return res.status(201).json({
                    success: true,
                    message: "Profile created successfully",
                    profile: createdProfile
                });
            }

            // If another request created the profile for this same user, read it back.
            if (isUniqueViolation(insertError)) {
                const { data: profileAfterConflict, error: conflictFetchError } =
                    await userSupabase
                        .from("profiles")
                        .select("id, public_id, display_name, created_at")
                        .eq("id", userId)
                        .maybeSingle();

                if (conflictFetchError) throw conflictFetchError;
                if (profileAfterConflict) {
                    return res.json({
                        success: true,
                        message: "Profile loaded",
                        profile: profileAfterConflict
                    });
                }

                // Otherwise the conflict was probably the public_id; try a new one.
                continue;
            }

            throw insertError;
        }

        return res.status(500).json({
            success: false,
            message: "Could not generate a unique visitor ID. Please try again."
        });
    } catch (error) {
        console.error("Profile create/load error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load your profile."
        });
    }
}

async function getMyProfile(req, res) {
    try {
        const userId = req.user.id;
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        const { data: profile, error } = await userSupabase
            .from("profiles")
            .select("id, public_id, display_name, created_at")
            .eq("id", userId)
            .maybeSingle();

        if (error) throw error;

        if (!profile) {
            return res.status(404).json({
                success: false,
                message: "Profile not found. Please refresh the page."
            });
        }

        return res.json({
            success: true,
            profile
        });
    } catch (error) {
        console.error("Get my profile error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load your profile."
        });
    }
}

async function updateMyNickname(req, res) {
    try {
        const userId = req.user.id;
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        const validation = validateNickname(req.body.display_name);
        if (!validation.ok) {
            return res.status(400).json({
                success: false,
                message: validation.message
            });
        }

        // Only update the current user's own row.
        const { data: profile, error } = await userSupabase
            .from("profiles")
            .update({ display_name: validation.value })
            .eq("id", userId)
            .select("id, public_id, display_name, created_at")
            .single();

        if (error) throw error;

        return res.json({
            success: true,
            message: "Nickname updated.",
            profile
        });
    } catch (error) {
        console.error("Update nickname error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not update nickname."
        });
    }
}

async function getPublicProfile(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);

        const publicId = String(req.params.publicId || "").trim().toUpperCase();
        const validFormat = /^RM-\d{4,8}$/i.test(publicId);
        if (!validFormat) {
            return res.status(400).json({
                success: false,
                message: "Invalid public ID format."
            });
        }

        // Only expose public-safe fields. Do NOT expose the internal auth user id.
        const { data: profile, error } = await userSupabase
            .from("profiles")
            .select("public_id, display_name, created_at")
            .eq("public_id", publicId)
            .maybeSingle();

        if (error) throw error;

        if (!profile) {
            return res.status(404).json({
                success: false,
                message: "Profile not found."
            });
        }

        // We need to know if this is the viewer's own profile so the UI can show edit controls.
        const { data: myProfile } = await userSupabase
            .from("profiles")
            .select("public_id")
            .eq("id", req.user.id)
            .maybeSingle();

        const isOwnProfile = !!(myProfile && myProfile.public_id === profile.public_id);

        return res.json({
            success: true,
            profile,
            isOwnProfile
        });
    } catch (error) {
        console.error("Get public profile error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not load that profile."
        });
    }
}

module.exports = {
    getOrCreateProfile,
    getMyProfile,
    updateMyNickname,
    getPublicProfile
};
