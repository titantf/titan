// /api/me: what belongs to the signed-in account and follows the player across
// the site and the launcher.
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { featuredBadgesRoutes } from "./me/featured-badges";
import { featuredItemsRoutes } from "./me/featured-items";
import { featuredStatsRoutes } from "./me/featured-stats";
import { navLayoutRoutes } from "./me/nav-layout";
import { newsRoutes } from "./me/news";
import { rebirthRoutes } from "./me/rebirth";
import { ownStrikeRoutes } from "./me/strikes";

export const meRoutes = new Hono<AppEnv>()
	.route("/featured-badges", featuredBadgesRoutes)
	.route("/featured-items", featuredItemsRoutes)
	.route("/featured-stats", featuredStatsRoutes)
	.route("/nav-layout", navLayoutRoutes)
	.route("/news", newsRoutes)
	.route("/rebirth", rebirthRoutes)
	.route("/strikes", ownStrikeRoutes);
