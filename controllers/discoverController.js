// Additive read-only discovery APIs built entirely on existing tables
// (profiles, photos, ratings, comments) using the visitor's own JWT so RLS stays intact.

const { createClient } = require("@supabase/supabase-js");

const PRIOR_WEIGHT = 3;
const SNAPSHOT_LIMIT = 1000;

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

function round(value, digits = 2) {
    if (value === null || value === undefined || Number.isNaN(value)) return null;
    const factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
}

function parseLimit(value, fallback, max) {
    const parsed = parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(Math.max(parsed, 1), max);
}

function daysSince(isoString, now) {
    const time = Date.parse(isoString);
    if (Number.isNaN(time)) return 9999;
    return Math.max(0, (now - time) / 86400000);
}

function makeSummary(rows, raterId) {
    const count = rows.length;
    const total = rows.reduce((sum, row) => sum + Number(row.score || 0), 0);
    const average = count > 0 ? round(total / count, 2) : null;
    const mine = rows.find((row) => row.rater_id === raterId);
    return {
        average,
        count,
        total,
        myScore: mine ? Number(mine.score) : null
    };
}

function bayesianAverage(summary, globalMean) {
    const prior = Number.isFinite(globalMean) ? globalMean : 3;
    return (summary.total + PRIOR_WEIGHT * prior) / (summary.count + PRIOR_WEIGHT);
}

async function loadCommunitySnapshot(userSupabase) {
    const [profilesRes, photosRes, ratingsRes, commentsRes] = await Promise.all([
        userSupabase.from("profiles").select("id, public_id, display_name, created_at").limit(SNAPSHOT_LIMIT),
        userSupabase.from("photos").select("id, user_id, storage_path, caption, created_at").order("created_at", { ascending: false }).limit(SNAPSHOT_LIMIT),
        userSupabase.from("ratings").select("photo_id, target_profile_id, rater_id, score").limit(SNAPSHOT_LIMIT),
        userSupabase.from("comments").select("photo_id, target_profile_id, author_id, created_at").limit(SNAPSHOT_LIMIT)
    ]);

    for (const [step, error] of [
        ["profiles", profilesRes.error],
        ["photos", photosRes.error],
        ["ratings", ratingsRes.error],
        ["comments", commentsRes.error]
    ]) {
        if (error) {
            const wrapped = new Error(error.message || `Could not load ${step}`);
            wrapped.step = step;
            throw wrapped;
        }
    }

    const profiles = profilesRes.data || [];
    const photos = photosRes.data || [];
    const ratings = ratingsRes.data || [];
    const comments = commentsRes.data || [];

    const profilesById = new Map();
    const publicIdsById = new Map();
    profiles.forEach((p) => {
        profilesById.set(p.id, p);
        publicIdsById.set(p.id, p.public_id);
    });

    const photoRatings = new Map();
    const profileRatings = new Map();
    ratings.forEach((r) => {
        if (r.photo_id) {
            if (!photoRatings.has(r.photo_id)) photoRatings.set(r.photo_id, []);
            photoRatings.get(r.photo_id).push(r);
        } else if (r.target_profile_id) {
            if (!profileRatings.has(r.target_profile_id)) profileRatings.set(r.target_profile_id, []);
            profileRatings.get(r.target_profile_id).push(r);
        }
    });

    const photoComments = new Map();
    const profileComments = new Map();
    comments.forEach((c) => {
        if (c.photo_id) {
            photoComments.set(c.photo_id, (photoComments.get(c.photo_id) || 0) + 1);
        } else if (c.target_profile_id) {
            profileComments.set(c.target_profile_id, (profileComments.get(c.target_profile_id) || 0) + 1);
        }
    });

    const allScores = ratings.map((r) => Number(r.score || 0)).filter((n) => n >= 1 && n <= 5);
    const globalMean = allScores.length > 0
        ? allScores.reduce((sum, n) => sum + n, 0) / allScores.length
        : 3;

    return {
        now: Date.now(),
        profiles,
        photos,
        profilesById,
        publicIdsById,
        photoRatings,
        profileRatings,
        photoComments,
        profileComments,
        globalMean
    };
}

function buildPhotoViews(snapshot, raterId) {
    const { now, photos, profilesById, publicIdsById, photoRatings, photoComments, globalMean } = snapshot;

    return photos.map((photo) => {
        const profile = profilesById.get(photo.user_id) || {};
        const rating = makeSummary(photoRatings.get(photo.id) || [], raterId);
        const bayesian = bayesianAverage(rating, globalMean);
        const commentCount = photoComments.get(photo.id) || 0;
        const ageDays = daysSince(photo.created_at, now);
        const recency = 0.6 + 0.4 * Math.exp(-ageDays / 21);
        const trendingScore = (bayesian * (1 + 0.1 * Math.min(rating.count, 20)) + 0.35 * commentCount) * recency;

        return {
            id: photo.id,
            storage_path: photo.storage_path,
            caption: photo.caption,
            created_at: photo.created_at,
            author: {
                user_id: photo.user_id,
                public_id: profile.public_id || publicIdsById.get(photo.user_id) || null,
                display_name: profile.display_name || "Unknown visitor"
            },
            average_rating: rating.average,
            rating_count: rating.count,
            my_rating: rating.myScore,
            bayesian_rating: round(bayesian, 3),
            comment_count: commentCount,
            trending_score: round(trendingScore, 3),
            age_days: round(ageDays, 1)
        };
    });
}

function buildProfileViews(snapshot, raterId) {
    const { now, profiles, photos, profilesById, photoRatings, profileRatings, photoComments, profileComments, globalMean } = snapshot;

    const photosByUser = new Map();
    photos.forEach((photo) => {
        if (!photosByUser.has(photo.user_id)) photosByUser.set(photo.user_id, []);
        photosByUser.get(photo.user_id).push(photo);
    });

    return profiles.map((profile) => {
        const ownPhotos = photosByUser.get(profile.id) || [];
        const ownPhotoRatingRows = ownPhotos.flatMap((p) => photoRatings.get(p.id) || []);
        const photoSummary = makeSummary(ownPhotoRatingRows, raterId);
        const presentationSummary = makeSummary(profileRatings.get(profile.id) || [], raterId);
        const presentationBayesian = bayesianAverage(presentationSummary, globalMean);
        const photoBayesian = photoSummary.count > 0 ? bayesianAverage(photoSummary, globalMean) : null;
        const photoCommentCount = ownPhotos.reduce((sum, p) => sum + (photoComments.get(p.id) || 0), 0);
        const profileCommentCount = profileComments.get(profile.id) || 0;
        const commentCount = photoCommentCount + profileCommentCount;
        const ageDays = daysSince(profile.created_at, now);
        const recency = 0.65 + 0.35 * Math.exp(-ageDays / 30);
        const activity = Math.min(ownPhotos.length, 8) * 0.3 + Math.min(commentCount, 20) * 0.15;
        const popularityScore = (presentationBayesian * 1.6 + (photoBayesian || 0) * 0.6 + activity) * recency;

        return {
            id: profile.id,
            public_id: profile.public_id,
            display_name: profile.display_name,
            created_at: profile.created_at,
            photo_count: ownPhotos.length,
            cover_photo: ownPhotos[0] ? {
                id: ownPhotos[0].id,
                storage_path: ownPhotos[0].storage_path
            } : null,
            recent_photos: ownPhotos.slice(0, 4).map((p) => ({
                id: p.id,
                storage_path: p.storage_path,
                caption: p.caption,
                created_at: p.created_at
            })),
            presentation: {
                average: presentationSummary.average,
                count: presentationSummary.count,
                myScore: presentationSummary.myScore,
                bayesian: round(presentationBayesian, 3)
            },
            photo_ratings: {
                average: photoSummary.average,
                count: photoSummary.count,
                myAverage: null
            },
            comment_count: commentCount,
            total_rating_count: presentationSummary.count + photoSummary.count,
            popularity_score: round(popularityScore, 3)
        };
    });
}

function buildBadges(view, photoRank, profileRank) {
    const badges = [];
    if (view.photo_ratings.count >= 3 && view.photo_ratings.average >= 4.5) {
        badges.push({ label: "Top rated photos", icon: "★", tone: "star" });
    }
    if (view.presentation.count >= 3 && view.presentation.average >= 4.5) {
        badges.push({ label: "Community favorite", icon: "✦", tone: "nebula" });
    }
    if (view.photo_count >= 5) {
        badges.push({ label: "Prolific creator", icon: "◈", tone: "success" });
    }
    if (view.comment_count >= 5) {
        badges.push({ label: "Conversation starter", icon: "💬", tone: "info" });
    }
    if (photoRank) badges.push({ label: `Photo leaderboard #${photoRank}`, icon: "🏆", tone: "star" });
    if (profileRank) badges.push({ label: `Profile leaderboard #${profileRank}`, icon: "🏅", tone: "nebula" });
    if (badges.length === 0) {
        badges.push({ label: "New visitor", icon: "✧", tone: "nebula" });
    }
    return badges;
}

function requireValidPublicId(value) {
    const publicId = String(value || "").trim().toUpperCase();
    return /^RM-\d{4,8}$/.test(publicId) ? publicId : null;
}

async function getExplore(req, res) {
    try {
        const userSupabase = getClient(req);
        const snapshot = await loadCommunitySnapshot(userSupabase);
        const limit = parseLimit(req.query.limit, 8, 24);
        const photoViews = buildPhotoViews(snapshot, req.user.id);
        const profileViews = buildProfileViews(snapshot, req.user.id);

        const trending_photos = photoViews
            .slice()
            .sort((a, b) => b.trending_score - a.trending_score ||
                (b.rating_count - a.rating_count) ||
                Date.parse(b.created_at) - Date.parse(a.created_at))
            .slice(0, limit);

        const popular_profiles = profileViews
            .filter((p) => p.photo_count > 0 || p.total_rating_count > 0 || p.comment_count > 0)
            .slice()
            .sort((a, b) => b.popularity_score - a.popularity_score ||
                (b.total_rating_count - a.total_rating_count) ||
                Date.parse(b.created_at) - Date.parse(a.created_at))
            .slice(0, limit);

        return res.json({
            success: true,
            generated_at: new Date(snapshot.now).toISOString(),
            rating_method: "Bayesian weighted average (prior weight 3, global mean prior); trending adds engagement and recency.",
            trending_photos,
            popular_profiles
        });
    } catch (error) {
        console.error("Explore error:", error);
        return res.status(500).json({ success: false, message: "Could not load Explore." });
    }
}

function rankLeaderboards(photoViews, profileViews) {
    const photos = photoViews
        .filter((p) => p.rating_count > 0)
        .slice()
        .sort((a, b) => b.bayesian_rating - a.bayesian_rating ||
            b.average_rating - a.average_rating ||
            b.rating_count - a.rating_count ||
            Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, 25)
        .map((p, index) => ({ rank: index + 1, ...p }));

    const profiles = profileViews
        .filter((p) => p.presentation.count > 0)
        .slice()
        .sort((a, b) => b.presentation.bayesian - a.presentation.bayesian ||
            b.presentation.average - a.presentation.average ||
            b.presentation.count - a.presentation.count ||
            Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, 25)
        .map((p, index) => ({ rank: index + 1, ...p }));

    return { photos, profiles };
}

async function getLeaderboards(req, res) {
    try {
        const userSupabase = getClient(req);
        const snapshot = await loadCommunitySnapshot(userSupabase);
        const photoViews = buildPhotoViews(snapshot, req.user.id);
        const profileViews = buildProfileViews(snapshot, req.user.id);
        const boards = rankLeaderboards(photoViews, profileViews);

        return res.json({
            success: true,
            generated_at: new Date(snapshot.now).toISOString(),
            method: "Ranked by Bayesian-weighted rating average (prior weight 3 using the site-wide mean), with raw average and vote count as tie-breakers. At least 1 rating required.",
            ...boards
        });
    } catch (error) {
        console.error("Leaderboards error:", error);
        return res.status(500).json({ success: false, message: "Could not load leaderboards." });
    }
}

async function getEnhancedProfile(req, res) {
    try {
        const publicId = requireValidPublicId(req.params.publicId);
        if (!publicId) {
            return res.status(400).json({ success: false, message: "Invalid public ID format." });
        }

        const userSupabase = getClient(req);
        const snapshot = await loadCommunitySnapshot(userSupabase);
        const profileViews = buildProfileViews(snapshot, req.user.id);
        const photoViews = buildPhotoViews(snapshot, req.user.id);
        const boards = rankLeaderboards(photoViews, profileViews);

        const view = profileViews.find((p) => p.public_id === publicId);
        if (!view) {
            return res.status(404).json({ success: false, message: "Profile not found." });
        }

        const photoRank = boards.photos.find((p) => p.author.public_id === publicId)?.rank || null;
        const profileRank = boards.profiles.find((p) => p.public_id === publicId)?.rank || null;
        const myPhotoRatings = photoViews
            .filter((p) => p.author.public_id === publicId && p.my_rating !== null)
            .map((p) => p.my_rating);

        return res.json({
            success: true,
            isOwnProfile: view.id === req.user.id,
            profile: {
                public_id: view.public_id,
                display_name: view.display_name,
                created_at: view.created_at
            },
            stats: {
                photo_count: view.photo_count,
                comment_count: view.comment_count,
                photo_average_rating: view.photo_ratings.average,
                photo_rating_count: view.photo_ratings.count,
                presentation_average_rating: view.presentation.average,
                presentation_rating_count: view.presentation.count,
                my_presentation_rating: view.presentation.myScore,
                my_photo_rating_average: myPhotoRatings.length > 0
                    ? round(myPhotoRatings.reduce((a, b) => a + b, 0) / myPhotoRatings.length, 1)
                    : null,
                photo_leaderboard_rank: photoRank,
                profile_leaderboard_rank: profileRank
            },
            badges: buildBadges(view, photoRank, profileRank),
            recent_photos: view.recent_photos
        });
    } catch (error) {
        console.error("Enhanced profile error:", error);
        return res.status(500).json({ success: false, message: "Could not load profile details." });
    }
}

module.exports = {
    getExplore,
    getLeaderboards,
    getEnhancedProfile
};
