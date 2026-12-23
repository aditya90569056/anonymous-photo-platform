
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");

const supabase = require("./config/supabase");
const userRoutes = require("./routes/userRoutes");
const photoRoutes = require("./routes/photoRoutes");
const ratingRoutes = require("./routes/ratingRoutes");
const commentRoutes = require("./routes/commentRoutes");
const searchRoutes = require("./routes/searchRoutes");
const reportRoutes = require("./routes/reportRoutes");

const app = express();
const PORT = process.env.PORT || 3000;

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
app.use(cors());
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

// Test API
app.get("/api/health", (req, res) => {
    res.json({
        success: true,
        message: "Anonymous Photo Platform API is running!"
    });
});
app.get("/api/test-supabase", async (req, res) => {
    try {
        const { data, error } = await supabase
            .from("profiles")
            .select("id")
            .limit(1);

        if (error) {
            throw error;
        }

        res.json({
            success: true,
            message: "Supabase connected successfully!",
            data
        });

    } catch (error) {
        console.error("Supabase error:", error.message);

        res.status(500).json({
            success: false,
            message: "Supabase connection failed",
            error: error.message
        });
    }
});
// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
