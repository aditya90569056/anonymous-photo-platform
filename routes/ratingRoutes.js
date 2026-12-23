const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const {
    getPhotoRatingSummary,
    ratePhoto,
    getProfileRatingSummary,
    rateProfile
} = require("../controllers/ratingController");

const ratingWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many rating requests. Please try again later." }
});

router.get("/photo/:photoId/summary", anonymousAuth, getPhotoRatingSummary);
router.put("/photo/:photoId", ratingWriteLimiter, anonymousAuth, ratePhoto);

router.get("/profile/:publicId/summary", anonymousAuth, getProfileRatingSummary);
router.put("/profile/:publicId", ratingWriteLimiter, anonymousAuth, rateProfile);

module.exports = router;
