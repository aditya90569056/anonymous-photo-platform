const express = require("express");
const router = express.Router();
const anonymousAuth = require("../middleware/anonymousAuth");
const { searchProfiles } = require("../controllers/searchController");

router.get("/", anonymousAuth, searchProfiles);

module.exports = router;
