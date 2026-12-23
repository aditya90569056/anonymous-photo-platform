const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const {
    createPhotoRecord,
    listMyPhotos,
    deleteMyPhoto,
    listPhotosByPublicProfile,
    listPublicFeed
} = require("../controllers/photoController");
const { listPhotoRating, ratePhoto } = require("../controllers/ratingController");

// Small safety limit for photo create/delete actions.
const photoWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many photo requests. Please try again later." }
});

// Public photo feed (newest first).
router.get("/", anonymousAuth, listPublicFeed);

// One rating per visitor for each photo; PUT creates or updates that rating.
router.get("/:photoId/ratings", anonymousAuth, listPhotoRating);
router.put("/:photoId/ratings", anonymousAuth, ratePhoto);

// Save a photo record after the file was uploaded to Supabase Storage.
router.post("/", photoWriteLimiter, anonymousAuth, createPhotoRecord);

// List the current visitor's own photos.
router.get("/mine", anonymousAuth, listMyPhotos);

// List photos for a public profile (used by profile page / later feed).
router.get("/by-profile/:publicId", anonymousAuth, listPhotosByPublicProfile);

// Delete one of the current visitor's own photos.
router.delete("/:id", photoWriteLimiter, anonymousAuth, deleteMyPhoto);

module.exports = router;
