const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const {
    listComments,
    createComment,
    updateMyComment,
    deleteMyComment
} = require("../controllers/commentController");

const commentWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many comment requests. Please try again later." }
});

function setPhotoTarget(req, _res, next) {
    req.targetType = "photo";
    next();
}

function setProfileTarget(req, _res, next) {
    req.targetType = "profile";
    next();
}

// List or post comments for a photo.
router.get("/photo/:targetId", anonymousAuth, setPhotoTarget, listComments);
router.post("/photo/:targetId", commentWriteLimiter, anonymousAuth, setPhotoTarget, createComment);

// List or post comments for a profile (targetId is the public ID).
router.get("/profile/:targetId", anonymousAuth, setProfileTarget, listComments);
router.post("/profile/:targetId", commentWriteLimiter, anonymousAuth, setProfileTarget, createComment);

// Edit or delete your own comment.
router.put("/:id", commentWriteLimiter, anonymousAuth, updateMyComment);
router.delete("/:id", commentWriteLimiter, anonymousAuth, deleteMyComment);

module.exports = router;
