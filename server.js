
require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const path = require("path");

const userRoutes = require("./routes/userRoutes");
const photoRoutes = require("./routes/photoRoutes");
const ratingRoutes = require("./routes/ratingRoutes");
const commentRoutes = require("./routes/commentRoutes");
const searchRoutes = require("./routes/searchRoutes");
const reportRoutes = require("./routes/reportRoutes");
const discoverRoutes = require("./routes/discoverRoutes");

const app = express();
const PORT = process.env.PORT || 3000;

// Render is the single trusted reverse-proxy hop in front of this service.
// Trust only one hop so req.ip (and rate-limit keys) use Render's forwarded client IP.
app.set("trust proxy", 1);

// Security + parsing middleware (must come before routes)
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
                styleSrc: ["'self'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com"],
                imgSrc: ["'self'", "data:", "https:"],
                connectSrc: [
                    "'self'",
                    "https://qbqadcbhncruamkimais.supabase.co"
                ],
                objectSrc: ["'none'"]
            }
        }
    })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve frontend files (HTML/CSS/JS in /public)
app.use(express.static(path.join(__dirname, "public")));

// API routes
app.use("/api/users", userRoutes);
app.use("/api/photos", photoRoutes);
app.use("/api/ratings", ratingRoutes);
app.use("/api/comments", commentRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/discover", discoverRoutes);

// Test API
app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "Anonymous Photo Platform API is running!"
    });
});
// Start server
app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
