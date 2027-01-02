// Reading the feed: its pages, the latest post, the filter a player saved for
// it (#1707) and where they stopped reading (#6991).

import {
	feedChoiceQuerySchema,
	feedChoiceSchema,
} from "@hype/contracts/feed-filter-schema";
import { parseFeedChoice } from "@hype/contracts/feed-kinds";
import { feedPlacesSchema } from "@hype/contracts/feed-places-schema";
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
	cursorAt,
	latestPostId,
	listFeed,
	listFeedAfter,
} from "../../services/social/feed";
import {
	readFeedChoice,
	saveFeedChoice,
} from "../../services/social/feed-choice";
import {
	readFeedPlaces,
	saveFeedPlaces,
} from "../../services/social/feed-places";
import { loadProfileOwner } from "../../services/social/profile-owner";
import { canViewProfile, resolveProfile } from "../../services/social/profiles";
import { actorOf, viewerOf } from "./context";

const feedQuery = cursorQuerySchema.extend({
	/** Poll for posts newer than this post id (replaces load_new_posts / get_latest_postid). */
	after: objectId.optional(),
	/** Starts the list with the posts of this moment (#6991), not the newest. */
	at: z.iso.datetime().optional(),
	/** Profile timeline: author key (SteamID64 etc.); empty when it is private. */
	author: z.string().max(64).optional(),
	scope: z.enum(FEED_SCOPES).default("all"),
	...feedChoiceQuerySchema.shape,
});

export const feedListRoutes = new Hono<AppEnv>()
	/**
	 * GET /feed?cursor&limit&scope&author — newest first, or ranked (`trending`,
	 * `foryou`); `after=<postId>` polls for newer posts, and `at=<time>` starts
	 * a list with the posts of that moment (#6991). `from`, `hide`, `show`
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
				{
					authorId,
					choice,
					cursor: q.cursor ?? (q.at ? cursorAt(new Date(q.at)) : undefined),
					limit: q.limit,
					scope: q.scope,
				},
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
	)
	/** GET /feed/places: where the player stopped reading, on every device (#6991). */
	.get(
		"/feed/places",
		describe({
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: feedPlacesSchema,
			summary: "Where you stopped reading the feed",
			tags: ["social"],
		}),
		requireUser,
		rateLimit({
			key: "social.feed-places.read",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", noQuerySchema),
		async (c) => c.json(await readFeedPlaces(actorOf(c).id))
	)
	/** PUT /feed/places { <scope>: { stop, seen, savedAt } }: the later one stays. */
	.put(
		"/feed/places",
		describe({
			description:
				"Keeps how far you read a list of the feed: `stop` is the time of the post you stopped at, `seen` of the newest one you have seen, `savedAt` when that was. Lists you do not name stay as they are, and so does a place that was saved later on another device. Places are kept 30 days. The answer is every place as saved.",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: feedPlacesSchema,
			summary: "Save where you stopped reading the feed",
			tags: ["social"],
		}),
		requireUser,
		rateLimit({
			key: "social.feed-places.write",
			max: 60,
			windowMs: 60_000,
		}),
		idempotent({ required: false }),
		validate("json", feedPlacesSchema),
		async (c) =>
			c.json(await saveFeedPlaces(actorOf(c).id, c.req.valid("json")))
	);
