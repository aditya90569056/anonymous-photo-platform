const express = require("express");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const {
    getOrCreateProfile,
    getMyProfile,
    updateMyNickname,
    getPublicProfile
} = require("../controllers/profileController");
// Public test route (useful for checking the server is up)
router.get("/test", (req, res) => {
    res.json({
        success: true,
        message: "User routes are working!"
    });
});

// Get-or-create the current visitor's profile (called by the frontend on load)
router.post("/profile", anonymousAuth, getOrCreateProfile);

// Get the current visitor's own profile
router.get("/profile", anonymousAuth, getMyProfile);

// Update the current visitor's nickname
router.patch("/profile", anonymousAuth, updateMyNickname);

// View a public profile by public ID (e.g. /api/users/profiles/RM-3326)
router.get("/profiles/:publicId", anonymousAuth, getPublicProfile);

module.exports = router;
