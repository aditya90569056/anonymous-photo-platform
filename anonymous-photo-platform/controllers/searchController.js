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

function sanitizeQuery(value) {
    if (typeof value !== "string") return "";
    // Nicknames and public IDs only use letters, numbers, spaces, _ and -.
    // Stripping other characters also prevents PostgREST wildcard abuse (% and _).
    return value.replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, 30);
}

async function searchProfiles(req, res) {
    try {
        const token = req.accessToken || req.headers.authorization.split(" ")[1];
        const userSupabase = getUserSupabase(token);
        const q = sanitizeQuery(req.query.q);

        if (q.length < 1) {
            return res.json({ success: true, query: "", profiles: [] });
        }

        const upperQ = q.toUpperCase();
        const { data: profiles, error } = await userSupabase
            .from("profiles")
            .select("public_id, display_name, created_at")
            .or(`public_id.ilike.%${q}%,display_name.ilike.%${q}%`)
            .limit(30);

        if (error) throw error;

        // Put exact public ID matches first, then prefix matches, then the rest.
        const sorted = (profiles || []).sort((a, b) => {
            const rank = (p) => {
                const pid = p.public_id.toUpperCase();
                if (pid === upperQ) return 0;
                if (pid.startsWith(upperQ)) return 1;
                if (p.display_name.toUpperCase().startsWith(upperQ)) return 2;
                return 3;
            };
            return rank(a) - rank(b);
        });

        const publicIds = sorted.map((p) => p.public_id);
        const photosByProfileId = {};

        if (publicIds.length > 0) {
            const { data: matchedProfiles, error: idError } = await userSupabase
                .from("profiles")
                .select("id, public_id")
                .in("public_id", publicIds);

            if (idError) throw idError;

            const idToPublicId = {};
            const userIds = (matchedProfiles || []).map((p) => {
                idToPublicId[p.id] = p.public_id;
                return p.id;
            });

            if (userIds.length > 0) {
                const { data: photos, error: photosError } = await userSupabase
                    .from("photos")
                    .select("id, user_id, storage_path, caption, created_at")
                    .in("user_id", userIds)
                    .order("created_at", { ascending: false });

                if (photosError) throw photosError;

                (photos || []).forEach((photo) => {
                    const key = idToPublicId[photo.user_id];
                    if (!key) return;
                    if (!photosByProfileId[key]) photosByProfileId[key] = [];
                    if (photosByProfileId[key].length < 3) {
                        photosByProfileId[key].push({
                            id: photo.id,
                            storage_path: photo.storage_path,
                            caption: photo.caption,
                            created_at: photo.created_at
                        });
                    }
                });
            }
        }

        return res.json({
            success: true,
            query: q,
            profiles: sorted.map((profile) => ({
                public_id: profile.public_id,
                display_name: profile.display_name,
                created_at: profile.created_at,
                photos: photosByProfileId[profile.public_id] || []
            }))
        });
    } catch (error) {
        console.error("Search error:", error);
        return res.status(500).json({ success: false, message: "Could not search visitors." });
    }
}

module.exports = { searchProfiles };
