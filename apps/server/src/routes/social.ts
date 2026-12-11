// Work package: social
//
// Activity feed, posts/comments, blog, patches, follows, profiles.
// Mounted at /api/social by ./index.ts (pre-wired).
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { blogRoutes } from "./social/blog";
import { feedRoutes } from "./social/feed";
import { followRoutes } from "./social/follows";
import { newsRoutes } from "./social/news";
import { profileRoutes } from "./social/profiles";
import { rssRoutes } from "./social/rss";
import { socialStaffRoutes } from "./social/staff";
import { staffNewsRoutes } from "./social/staff-news";

export const socialRoutes = new Hono<AppEnv>()
	.route("/", feedRoutes)
	.route("/", blogRoutes)
	.route("/", newsRoutes)
	.route("/follows", followRoutes)
	.route("/profiles", profileRoutes)
	.route("/rss", rssRoutes)
	// Staff console posts manager (mod and up).
	.route("/staff", socialStaffRoutes)
	// Staff console news manager: /staff/blog and /staff/patches.
	.route("/staff", staffNewsRoutes);
