// Follows (one way, like X). Following someone puts their posts in your
// Following feed; their profile says "Follows you" when they follow you.
//
//   GET /follows/:steamId               user    do I follow them, do they follow me
//   PUT /follows/:steamId { following } user    follow or unfollow (explicit state); notifyPosts: the bell
//   GET /follows/:steamId/counts        public  followers, following and friends counts
//   GET /follows/:steamId/followers     public  who follows them (privacy settings: owner, staff)
//   GET /follows/:steamId/following     public  who they follow (same rule)
import {
	FOLLOW_LIST_KINDS,
	FOLLOW_LIST_PAGE,
	followBodySchema,
	followCountsSchema,
	followListPageSchema,
	followStatusSchema,
} from "@hype/contracts/follows";
import { mongoose } from "@hype/db";
import { MAX_LIMIT } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { followCounts, listFollows } from "../../services/social/follow-lists";
import { followStatus, setFollow } from "../../services/social/follows";
import { countFollowFromPost } from "../../services/social/post-views";
import { viewerOf } from "./context";

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/u, "Invalid SteamID64"),
});

const listParam = steamIdParam.extend({ kind: z.enum(FOLLOW_LIST_KINDS) });

const listQuery = z.object({
	cursor: z.string().max(512).optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(MAX_LIMIT)
		.default(FOLLOW_LIST_PAGE),
});

const followLimit = rateLimit({
	key: "social.follow",
	max: 30,
	windowMs: 60_000,
});

const viewerId = (c: Parameters<typeof currentUser>[0]) =>
	new mongoose.Types.ObjectId(currentUser(c).id);

export const followRoutes = new Hono<AppEnv>()
	.get(
		"/:steamId/counts",
		describe({
			errors: [{ code: "PLAYER_NOT_FOUND", status: 404 }],
			response: followCountsSchema,
			summary:
				"How many players follow a player, how many they follow, and how many friends they have (null when not shown to you)",
			tags: ["social"],
		}),
		validate("param", steamIdParam),
		async (c) =>
			c.json(await followCounts(c.req.valid("param").steamId, viewerOf(c)))
	)
	.get(
		"/:steamId/:kind{followers|following}",
		describe({
			errors: [
				{ code: "PLAYER_NOT_FOUND", status: 404 },
				{ code: "FORBIDDEN", status: 403 },
			],
			response: followListPageSchema,
			summary:
				"A player's followers or the players they follow, newest first, each marked with whether they follow you",
			tags: ["social"],
		}),
		validate("param", listParam),
		validate("query", listQuery),
		async (c) => {
			const { kind, steamId } = c.req.valid("param");
			return c.json(
				await listFollows(steamId, kind, c.req.valid("query"), viewerOf(c))
			);
		}
	)
	.get(
		"/:steamId",
		describe({
			errors: [{ code: "PLAYER_NOT_FOUND", status: 404 }],
			response: followStatusSchema,
			summary: "Whether you follow a player and whether they follow you",
			tags: ["social"],
		}),
		requireUser,
		validate("param", steamIdParam),
		async (c) =>
			c.json(await followStatus(viewerId(c), c.req.valid("param").steamId))
	)
	.put(
		"/:steamId",
		describe({
			errors: [
				{ code: "PLAYER_NOT_FOUND", status: 404 },
				{ code: "CANNOT_FOLLOW_SELF", status: 400 },
				{ code: "FOLLOW_LIMIT", status: 409 },
			],
			response: followStatusSchema,
			summary: "Follow or unfollow a player (explicit state, safe to retry)",
			tags: ["social"],
		}),
		requireUser,
		followLimit,
		validate("param", steamIdParam),
		validate("json", followBodySchema),
		async (c) => {
			const { steamId } = c.req.valid("param");
			const { following, notifyPosts, viaPostId } = c.req.valid("json");
			const fromPost = following && viaPostId ? viaPostId : null;
			// A follow from a post counts in its insights when it is new (#790).
			const before = fromPost
				? await followStatus(viewerId(c), steamId).catch(() => null)
				: null;
			const status = await setFollow(
				viewerId(c),
				steamId,
				following,
				notifyPosts
			);
			const viewer = viewerOf(c);
			if (fromPost && viewer && before && !before.following) {
				await countFollowFromPost(fromPost, viewer, steamId);
			}
			return c.json(status);
		}
	);
