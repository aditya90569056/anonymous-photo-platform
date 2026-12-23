const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const { createReport, listMyReports } = require("../controllers/reportController");

// Small limit to discourage report spam.
const reportWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many report requests. Please try again later." }
});

// View your own submitted reports (RLS enforced).
router.get("/mine", anonymousAuth, listMyReports);

// Submit a report. No PUT/DELETE routes: reports are immutable to visitors.
router.post("/", reportWriteLimiter, anonymousAuth, createReport);

module.exports = router;
