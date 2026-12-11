// RSS feeds: /api/social/rss/{activity,blogs,patches}.
import { Hono } from "hono";

import { ENV } from "../../env.server";
import type { AppEnv } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { activityRss, blogsRss, patchesRss } from "../../services/social/rss";

const TRAILING_SLASH = /\/$/u;
/** Public web origin (never the request Host header — legacy host-header injection). */
const origin = () => ENV.BETTER_AUTH_URL.replace(TRAILING_SLASH, "");

const xml = (body: string) =>
	new Response(body, {
		headers: {
			"cache-control": "public, max-age=300",
			"content-type": "application/rss+xml; charset=utf-8",
		},
	});

const RSS = { contentType: "application/rss+xml" } as const;

export const rssRoutes = new Hono<AppEnv>()
	.get(
		"/activity",
		describe({ ...RSS, summary: "Activity feed (RSS 2.0)" }),
		async () => xml(await activityRss(origin()))
	)
	.get(
		"/blogs",
		describe({ ...RSS, summary: "Blog posts (RSS 2.0)" }),
		async () => xml(await blogsRss(origin()))
	)
	.get(
		"/patches",
		describe({ ...RSS, summary: "Patch notes (RSS 2.0)" }),
		async () => xml(await patchesRss(origin()))
	);
