// Reading the feed: its pages, the latest post, and the filter a player saved
// for it (#1707).

import {
	feedChoiceQuerySchema,
	feedChoiceSchema,
} from "@hype/contracts/feed-filter-schema";
import { parseFeedChoice } from "@hype/contracts/feed-kinds";
import { FEED_SCOPES } from "@hype/contracts/news";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	latestPostId,
	listFeed,
	listFeedAfter,
} from "../../services/social/feed";
import {
	readFeedChoice,
	saveFeedChoice,
} from "../../services/social/feed-choice";
import { loadProfileOwner } from "../../services/social/profile-owner";
import { canViewProfile, resolveProfile } from "../../services/social/profiles";
import { actorOf, viewerOf } from "./context";

const feedQuery = cursorQuerySchema.extend({
	/** Poll for posts newer than this post id (replaces load_new_posts / get_latest_postid). */
	after: objectId.optional(),
	/** Profile timeline: author key (SteamID64 etc.); empty when it is private. */
	author: z.string().max(64).optional(),
	scope: z.enum(FEED_SCOPES).default("all"),
	...feedChoiceQuerySchema.shape,
});

export const feedListRoutes = new Hono<AppEnv>()
	/**
	 * GET /feed?cursor&limit&scope&author — newest first, or ranked (`trending`,
	 * `foryou`); `after=<postId>` polls for newer posts. `from`, `hide`, `show`
	 * and `rarity` narrow it (#1707, @hype/contracts/feed-kinds).
	 */
	.get("/feed", validate("query", feedQuery), async (c) => {
		const q = c.req.valid("query");
		const viewer = viewerOf(c);
		const choice = parseFeedChoice(q);
		let authorId: string | undefined;
		if (q.author) {
			const ref = await resolveProfile(q.author);
			// As the other lists of a profile: private means nothing to read here.
			if (
				!(ref && canViewProfile(await loadProfileOwner(ref.steamId), viewer))
			) {
				return c.json({ items: [], nextCursor: null });
			}
			authorId = String(ref.userId);
		}
		if (q.after) {
			return c.json(
				await listFeedAfter(
					q.after,
					{ authorId, choice, scope: q.scope },
					viewer
				)
			);
		}
		return c.json(
			await listFeed(
				{ authorId, choice, cursor: q.cursor, limit: q.limit, scope: q.scope },
				viewer
			)
		);
	})
	/** GET /feed/latest → { id } (get_latest_postid.php). */
	.get("/feed/latest", async (c) => c.json({ id: await latestPostId() }))
	/** GET /feed/filter: what the player filters the feed by, on every device (#1707). */
	.get(
		"/feed/filter",
		describe({
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: feedChoiceSchema,
			summary: "Your feed filter",
			tags: ["social"],
		}),
		requireUser,
		rateLimit({
			key: "social.feed-filter.read",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", noQuerySchema),
		async (c) => c.json(await readFeedChoice(actorOf(c).id))
	)
	/** PUT /feed/filter { from, off, rarity }: replaces it. */
	.put(
		"/feed/filter",
		describe({
			description:
				"Replaces the filter: whose posts (`from`), the post kinds switched off (`off`; unknown ones are dropped) and the lowest rarity of item posts (`rarity`, null for any). The answer is the filter as saved.",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: feedChoiceSchema,
			summary: "Save your feed filter",
			tags: ["social"],
		}),
		requireUser,
		rateLimit({
			key: "social.feed-filter.write",
			max: 60,
			windowMs: 60_000,
		}),
		idempotent({ required: false }),
		validate("json", feedChoiceSchema),
		async (c) =>
			c.json(await saveFeedChoice(actorOf(c).id, c.req.valid("json")))
	);
