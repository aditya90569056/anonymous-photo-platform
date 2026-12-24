const express = require("express");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const {
    getExplore,
    getLeaderboards,
    getEnhancedProfile
} = require("../controllers/discoverController");

// Read-only additive discovery endpoints; all queries run with the visitor's JWT (RLS preserved).
router.get("/explore", anonymousAuth, getExplore);
router.get("/leaderboards", anonymousAuth, getLeaderboards);
router.get("/profiles/:publicId", anonymousAuth, getEnhancedProfile);

module.exports = router;
