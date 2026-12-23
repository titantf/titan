// Post insights (#790): counting views and profile visits of activity posts,
// and the author's insights and activity list. The whole profile's numbers are
// in ./profile-insights.

import {
	postActivityQuerySchema,
	postActivitySchema,
	postInsightsQuerySchema,
	postInsightsSchema,
	postViewsBodySchema,
	postViewsResponseSchema,
} from "@hype/contracts/social-insights";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	postActivity,
	postInsights,
} from "../../services/social/post-insights";
import {
	recordPostViews,
	recordProfileVisit,
	recordShare,
} from "../../services/social/post-views";
import { viewerOf } from "./context";
import { readerOf } from "./profile-insights";

const idParam = z.object({ id: objectId });

/** Feeds send a batch every few seconds while someone scrolls. */
const viewLimit = () =>
	rateLimit({ key: "social.post.view", max: 120, windowMs: 60_000 });

export const insightRoutes = new Hono<AppEnv>()
	/** POST /posts/views { ids } — posts that were on the reader's screen. */
	.post(
		"/posts/views",
		describe({
			response: postViewsResponseSchema,
			summary: "Count views of posts the reader saw",
		}),
		viewLimit(),
		validate("json", postViewsBodySchema),
		async (c) => {
			const { from, ids } = c.req.valid("json");
			return c.json({
				counted: await recordPostViews(ids, readerOf(c), new Date(), from),
			});
		}
	)
	/** POST /posts/:id/profile-visit — the reader opened the author's profile from the post. */
	.post(
		"/posts/:id/profile-visit",
		describe({
			response: postViewsResponseSchema,
			summary: "Count a profile visit from a post",
		}),
		viewLimit(),
		validate("param", idParam),
		async (c) =>
			c.json({
				counted: await recordProfileVisit(c.req.valid("param").id, readerOf(c)),
			})
	)
	/** POST /posts/:id/share — the reader copied the post's link. */
	.post(
		"/posts/:id/share",
		describe({
			response: postViewsResponseSchema,
			summary: "Count a share of a post",
		}),
		viewLimit(),
		validate("param", idParam),
		async (c) =>
			c.json({
				counted: await recordShare(c.req.valid("param").id, readerOf(c)),
			})
	)
	/** GET /posts/:id/insights?audience&range — for its author and staff. */
	.get(
		"/posts/:id/insights",
		describe({
			errors: [{ code: "FORBIDDEN", status: 403 }],
			response: postInsightsSchema,
			summary: "Insights of a post, for its author and staff",
		}),
		requireUser,
		validate("param", idParam),
		validate("query", postInsightsQuerySchema),
		async (c) =>
			c.json(
				await postInsights(
					c.req.valid("param").id,
					viewerOf(c),
					c.req.valid("query")
				)
			)
	)
	/** GET /posts/:id/activity?sort&cursor — who liked your post. */
	.get(
		"/posts/:id/activity",
		describe({
			errors: [{ code: "FORBIDDEN", status: 403 }],
			response: postActivitySchema,
			summary: "Activity on your own post",
		}),
		requireUser,
		validate("param", idParam),
		validate("query", postActivityQuerySchema),
		async (c) =>
			c.json(
				await postActivity(
					c.req.valid("param").id,
					viewerOf(c),
					c.req.valid("query")
				)
			)
	);
