// GET /api/version: the build the site runs (services/site-version.ts). Check
// it after a deploy: `commit` is the API image's commit, `components` the
// API's, the web app's and the docs' builds. The web app answers the same at
// /version.json (a rewrite in apps/web/next.config.ts). Never cached.
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { describe } from "../lib/route-meta";
import { siteVersion, siteVersionSchema } from "../services/site-version";

export const versionRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		description:
			"Commit, build number and build time of the API, the web app and the docs, written when their images were built.",
		response: siteVersionSchema,
		summary: "Running build",
		tags: ["core"],
	}),
	async (c) => {
		c.header("Cache-Control", "no-store");
		return c.json(await siteVersion());
	}
);
