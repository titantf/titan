// Work package: social
//
// Activity feed, posts/comments, blog, patches, follows, profiles.
// Mounted at /api/social by ./index.ts (pre-wired).
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { blockRoutes } from "./social/blocks";
import { blogRoutes } from "./social/blog";
import { countRoutes } from "./social/counts";
import { editRoutes } from "./social/edits";
import { feedRoutes } from "./social/feed";
import { followRoutes } from "./social/follows";
import { insightRoutes } from "./social/insights";
import { levelRoutes } from "./social/levels";
import { linkCardRoutes } from "./social/link-cards";
import { newsRoutes } from "./social/news";
import { playerCardRoutes } from "./social/players";
import { profileBanRoutes } from "./social/profile-bans";
import { profileInsightRoutes } from "./social/profile-insights";
import { profileRoutes } from "./social/profiles";
import { rssRoutes } from "./social/rss";
import { socialStaffRoutes } from "./social/staff";
import { staffNewsRoutes } from "./social/staff-news";
import { streakRoutes } from "./social/streaks";

export const socialRoutes = new Hono<AppEnv>()
	.route("/", feedRoutes)
	// Edit history and comment edits (#908).
	.route("/", editRoutes)
	.route("/", insightRoutes)
	// A player's own Insights page (#924).
	.route("/insights", profileInsightRoutes)
	.route("/", blogRoutes)
	.route("/", newsRoutes)
	.route("/", linkCardRoutes)
	.route("/follows", followRoutes)
	.route("/blocks", blockRoutes)
	// A player's public ban history (#433), the profile's "Ban history" card.
	.route("/profiles", profileBanRoutes)
	.route("/profiles", profileRoutes)
	.route("/rss", rssRoutes)
	// Likes and comment counts of the posts on screen (#1567).
	.route("/counts", countRoutes)
	.route("/levels", levelRoutes)
	.route("/players", playerCardRoutes)
	.route("/streaks", streakRoutes)
	// Staff console posts manager (mod and up).
	.route("/staff", socialStaffRoutes)
	// Staff console news manager: /staff/blog and /staff/patches.
	.route("/staff", staffNewsRoutes);
