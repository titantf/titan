// /api/me: settings that belong to the signed-in account and follow the player
// across the site and the launcher.
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { navLayoutRoutes } from "./me/nav-layout";

export const meRoutes = new Hono<AppEnv>().route(
	"/nav-layout",
	navLayoutRoutes
);
