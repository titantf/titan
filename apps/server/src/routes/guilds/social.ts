// The social side of a guild's page: the guild log and the guild posts.
// Mounted under /api/guilds by ../guilds.ts (see the route list there). What a
// visitor may see is decided in services/guilds/activity.ts and posts.ts.
// Likes, comments, edits, reports and the author's own delete are those of
// every activity post (/api/social/posts/:id).

import {
	createGuildPostSchema,
	guildActivityQuerySchema,
	guildActivitySchema,
	guildPostCreatedSchema,
	guildPostPageSchema,
	pinGuildPostSchema,
} from "@hype/contracts/guild-social";
import { guildOkSchema } from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS as RANK } from "@hype/contracts/guilds-limits";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { guildActivity } from "../../services/guilds/activity";
import {
	createGuildPost,
	listGuildPosts,
	pinGuildPost,
	removeGuildPost,
} from "../../services/guilds/posts";
import { pollChoiceShape } from "../poll-schema";
import { actorOf, viewerOf } from "../social/context";
import { mutationLimit, tagParam } from "./shared";

const postParam = tagParam.extend({ postId: objectId });

const rankErrors = [
	{ code: "GUILD_NOT_FOUND", status: 404 },
	{ code: "NOT_A_MEMBER", status: 403 },
	{ code: "GUILD_RANK_TOO_LOW", status: 403 },
	{ code: "GUILD_POST_NOT_FOUND", status: 404 },
] as const;

export const guildSocialRoutes = new Hono<AppEnv>()
	.get(
		"/:tag/activity",
		describe({
			errors: [{ code: "GUILD_NOT_FOUND", status: 404 }],
			response: guildActivitySchema,
			summary: "The guild log, newest first (contract lines: members only)",
			tags: ["guilds"],
		}),
		validate("param", tagParam),
		validate("query", guildActivityQuerySchema),
		async (c) =>
			c.json(
				await guildActivity(
					c.req.valid("param").tag,
					c.get("user") ?? null,
					c.req.valid("query")
				)
			)
	)
	.get(
		"/:tag/posts",
		describe({
			errors: [{ code: "GUILD_NOT_FOUND", status: 404 }],
			response: guildPostPageSchema,
			summary: "Guild posts, newest first (guild-only ones: members only)",
			tags: ["guilds"],
		}),
		validate("param", tagParam),
		validate("query", cursorQuerySchema),
		async (c) =>
			c.json(
				await listGuildPosts(
					c.req.valid("param").tag,
					viewerOf(c),
					c.req.valid("query")
				)
			)
	)
	.post(
		"/:tag/posts",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
				{ code: "DUPLICATE_POST", status: 409 },
			],
			response: guildPostCreatedSchema,
			status: 201,
			summary: "Write a post on the guild page (member)",
			tags: ["guilds"],
		}),
		requireUser,
		// One limit with the main feed: the same posts, written elsewhere.
		rateLimit({ key: "social.post", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate("param", tagParam),
		validate("json", createGuildPostSchema.extend(pollChoiceShape)),
		async (c) =>
			c.json(
				await createGuildPost(
					actorOf(c),
					c.req.valid("param").tag,
					c.req.valid("json")
				),
				201
			)
	)
	.put(
		"/:tag/posts/:postId/pin",
		describe({
			errors: [...rankErrors],
			response: guildOkSchema,
			summary: `Pin or unpin a guild post (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("posts"),
		idempotent(),
		validate("param", postParam),
		validate("json", pinGuildPostSchema),
		async (c) => {
			const { postId, tag } = c.req.valid("param");
			await pinGuildPost(actorOf(c), tag, postId, c.req.valid("json").pinned);
			return c.json({ ok: true as const });
		}
	)
	.delete(
		"/:tag/posts/:postId",
		describe({
			errors: [...rankErrors],
			response: guildOkSchema,
			summary: `Remove a member's guild post (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("posts"),
		idempotent(),
		validate("param", postParam),
		async (c) => {
			const { postId, tag } = c.req.valid("param");
			await removeGuildPost(actorOf(c), tag, postId);
			return c.json({ ok: true as const });
		}
	);
