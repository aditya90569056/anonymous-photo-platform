const supabase = require("../config/supabase");

async function anonymousAuth(req, res, next) {
    try {
        // Read the "Authorization: Bearer <token>" header sent by the browser.
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication token missing"
            });
        }

        // Extract the token part after "Bearer ".
        const token = authHeader.split(" ")[1];

        // Ask Supabase who this token belongs to.
        const { data, error } = await supabase.auth.getUser(token);

        if (error || !data.user) {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token"
            });
        }

        // This project is anonymous-only. Reject non-anonymous sessions on these routes.
        if (!data.user.is_anonymous) {
            return res.status(403).json({
                success: false,
                message: "Anonymous session required"
            });
        }

        // Attach the verified user to the request so controllers can use req.user.id.
        req.user = data.user;
        req.accessToken = token;

        next();
    } catch (error) {
        console.error("Authentication error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Authentication failed"
        });
    }
}

module.exports = anonymousAuth;