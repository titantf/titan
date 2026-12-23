// Profile insights (#924), under /api/social/insights: a player's own numbers
// (staff may open anyone's), and the counting of profile views and clicks on
// a profile's links.
import {
	countedResponseSchema,
	insightPostsQuerySchema,
	insightPostsSchema,
	profileInsightsQuerySchema,
	profileInsightsSchema,
	profileLinkBodySchema,
	profileSteamIdParamSchema,
	profileViewBodySchema,
} from "@hype/contracts/profile-insights";
import { Hono } from "hono";

import {
	type AppContext,
	type AppEnv,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { getClientIp } from "../../lib/rate-limit";
import { describe } from "../../lib/route-meta";
import { profileInsights } from "../../services/social/profile-insights/overview";
import { insightPosts } from "../../services/social/profile-insights/posts";
import {
	recordLinkClick,
	recordProfileView,
} from "../../services/social/profile-insights/record";
import type { Reader } from "../../services/social/reader";
import { viewerOf } from "./context";

/** Who is reading; the country is Cloudflare's, never looked up from the IP. */
export const readerOf = (c: AppContext): Reader => ({
	agent: c.req.header("user-agent") ?? null,
	country: c.req.header("cf-ipcountry") ?? null,
	ip: getClientIp(c),
	viewer: viewerOf(c),
});

const countLimit = () =>
	rateLimit({ key: "social.profile.view", max: 60, windowMs: 60_000 });
const readLimit = () =>
	rateLimit({ key: "social.insights", max: 120, windowMs: 60_000 });

export const profileInsightRoutes = new Hono<AppEnv>()
	/** GET /insights?range&player — the overview. */
	.get(
		"/",
		describe({
			errors: [{ code: "FORBIDDEN", status: 403 }],
			response: profileInsightsSchema,
			summary: "Your profile insights",
		}),
		requireUser,
		readLimit(),
		validate("query", profileInsightsQuerySchema),
		async (c) =>
			c.json(await profileInsights(viewerOf(c), c.req.valid("query")))
	)
	/** GET /insights/posts?kind&sort&q&page&player — your posts with numbers. */
	.get(
		"/posts",
		describe({
			errors: [{ code: "FORBIDDEN", status: 403 }],
			response: insightPostsSchema,
			summary: "Your posts or replies with their numbers",
		}),
		requireUser,
		readLimit(),
		validate("query", insightPostsQuerySchema),
		async (c) => c.json(await insightPosts(viewerOf(c), c.req.valid("query")))
	)
	/** POST /insights/profiles/:steamId/view { from } — the profile was opened. */
	.post(
		"/profiles/:steamId/view",
		describe({
			errors: [{ code: "PLAYER_NOT_FOUND", status: 404 }],
			response: countedResponseSchema,
			summary: "Count a view of a profile",
		}),
		countLimit(),
		validate("param", profileSteamIdParamSchema),
		validate("json", profileViewBodySchema),
		async (c) =>
			c.json({
				counted: await recordProfileView(
					c.req.valid("param").steamId,
					c.req.valid("json").from,
					readerOf(c)
				),
			})
	)
	/** POST /insights/profiles/:steamId/link { link } — a profile link was clicked. */
	.post(
		"/profiles/:steamId/link",
		describe({
			errors: [{ code: "PLAYER_NOT_FOUND", status: 404 }],
			response: countedResponseSchema,
			summary: "Count a click on a link of a profile",
		}),
		countLimit(),
		validate("param", profileSteamIdParamSchema),
		validate("json", profileLinkBodySchema),
		async (c) =>
			c.json({
				counted: await recordLinkClick(
					c.req.valid("param").steamId,
					c.req.valid("json").link,
					readerOf(c)
				),
			})
	);
