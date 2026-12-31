// Work package: guilds (player clans). Mounted at /api/guilds by ./index.ts.
//
//   GET    /                                  leaderboard (public; ?page&limit&q)
//   GET    /me                                my membership, invites, requests (user)
//   POST   /                                  create (user in no guild)
//   GET    /:tag                              guild page (public; viewer fields when signed in)
//   PATCH  /:tag                              settings (owner)
//   DELETE /:tag                              disband (owner)
//   POST   /:tag/join                         join / accept invite / request (user)
//   DELETE /:tag/pending                      withdraw own request or decline own invite (user)
//   POST   /:tag/leave                        leave (officer, member)
//   POST   /:tag/invites                      invite by SteamID64 (officer, owner)
//   DELETE /:tag/invites/:userId              revoke invite (officer, owner)
//   GET    /:tag/invite-search                find players to invite (officer, owner; ?q)
//   GET    /:tag/links                        invite links that still work (officer, owner)
//   POST   /:tag/links                        make an invite link (officer, owner)
//   DELETE /:tag/links/:linkId                cancel an invite link (officer, owner)
//   GET    /invite-links/:code                the guild a link opens (public)
//   POST   /invite-links/:code/join           join through a link (user in no guild)
//   GET    /:tag/activity                     the guild log (public; contract lines: member)
//   GET    /:tag/posts                        guild posts (public ones; all of them: member)
//   POST   /:tag/posts                        write a post (member)
//   PUT    /:tag/posts/:postId/pin            pin or unpin a post (officer, owner)
//   DELETE /:tag/posts/:postId                remove a post (officer, owner)
//   POST   /:tag/requests/:userId/accept      accept request (officer, owner)
//   POST   /:tag/requests/:userId/decline     decline request (officer, owner)
//   PUT    /:tag/members/:userId/rank         promote / demote (owner)
//   DELETE /:tag/members/:userId              kick (owner: officers + members; officer: members)
//   POST   /:tag/transfer                     hand over ownership (owner)
//   GET    /:tag/contracts                    this week's picked contracts and bars (member)
//   GET    /:tag/contracts/pool               contracts that can be picked (officer, owner)
//   POST   /:tag/contracts                    pick a contract for this week (officer, owner)
//   PUT    /:tag/contracts/:contractId/pin    pin or unpin a picked contract (officer, owner)
//   GET    /:tag/contracts/last-week          last week's final bars (member)
//   GET    /:tag/rival-trophies               this week's rival and the trophy shelf (member)
//   PATCH  /admin/:id                         staff rename (mod)
//   POST   /admin/:id/owner                   staff: a new owner (admin)
//   DELETE /admin/:id                         staff disband (admin)
//
// services/guilds (guards.ts) checks the rank in each transaction; this file only resolves who is asking.
// Contracts: ./guilds/contracts.ts; invite search and links: ./guilds/invites.ts; log and posts: ./guilds/social.ts.

import {
	createGuildSchema,
	GUILD_RANKING_BOARDS,
	guildDetailSchema,
	guildInviteSchema,
	guildJoinResultSchema,
	guildOkSchema,
	guildPageSchema,
	guildRankSchema,
	guildSummarySchema,
	guildTagSchema,
	guildTransferSchema,
	myGuildsSchema,
	updateGuildSchema,
} from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS as RANK } from "@hype/contracts/guilds-limits";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentUser,
	objectId,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { successLimit } from "../lib/success-limit";
import { toSummary } from "../services/guilds/dto";
import { invitePlayer, revokeInvite } from "../services/guilds/invites";
import {
	acceptRequest,
	createGuild,
	declineRequest,
	dropOwnPending,
	joinGuild,
	updateGuild,
} from "../services/guilds/membership";
import {
	disbandGuild,
	kickMember,
	leaveGuild,
	setMemberRank,
	transferOwnership,
} from "../services/guilds/ranks";
import {
	getGuildDetail,
	getMyGuilds,
	leaderboardPosition,
	listGuilds,
} from "../services/guilds/read";
import { GUILD_LIST_CACHE } from "../services/guilds/stats";
import { cached } from "../services/stats/cache";
import { guildContractRoutes } from "./guilds/contracts";
import { guildInviteRoutes } from "./guilds/invites";
import { actorOf, mutationLimit, tagParam } from "./guilds/shared";
import { guildSocialRoutes } from "./guilds/social";
import { guildStaffRoutes } from "./guilds/staff";

const memberParam = z.object({ tag: guildTagSchema, userId: objectId });
const listQuery = pageQuerySchema.extend({
	board: z.enum(GUILD_RANKING_BOARDS).default("season"),
	q: z.string().trim().max(32).optional(),
});
const inviteResult = z.object({ status: z.enum(["invited", "joined"]) });

/** Leaderboard pages are cached in-process this long (writers clear them). */
const LIST_TTL_MS = 30_000;

const ok = { ok: true as const };

/* --------------------------------- players -------------------------------- */

export const guildsRoutes = new Hono<AppEnv>()
	.route("/admin", guildStaffRoutes)
	.route("/", guildContractRoutes)
	.route("/", guildInviteRoutes)
	.route("/", guildSocialRoutes)
	.get(
		"/",
		describe({
			response: guildPageSchema,
			summary: "Guild leaderboard (this season, or all time)",
			tags: ["guilds"],
		}),
		validate("query", listQuery),
		async (c) => {
			const query = c.req.valid("query");
			const page = parsePage(query, { defaultLimit: 25 });
			const result = query.q
				? await listGuilds(page, query.q, query.board)
				: await cached(
						`${GUILD_LIST_CACHE}${query.board}:${page.page}:${page.limit}`,
						LIST_TTL_MS,
						() => listGuilds(page, undefined, query.board)
					);
			cacheFor(c, 30);
			return c.json(result);
		}
	)
	.get(
		"/me",
		describe({
			response: myGuildsSchema,
			summary: "My guild, invites and requests",
			tags: ["guilds"],
		}),
		requireUser,
		async (c) => c.json(await getMyGuilds(currentUser(c).id))
	)
	.post(
		"/",
		describe({
			errors: [
				{ code: "ALREADY_IN_GUILD", status: 409 },
				{ code: "GUILD_TAG_TAKEN", status: 409 },
				{ code: "GUILD_NAME_TAKEN", status: 409 },
			],
			response: z.object({ guild: guildSummarySchema }),
			status: 201,
			summary: "Create a guild",
			tags: ["guilds"],
		}),
		requireUser,
		idempotent(),
		successLimit({ key: "guilds.create", max: 5, windowMs: 3_600_000 }),
		validate("json", createGuildSchema),
		async (c) => {
			const guild = await createGuild(actorOf(c), c.req.valid("json"));
			return c.json(
				{ guild: toSummary(guild, await leaderboardPosition(guild)) },
				201
			);
		}
	)
	.get(
		"/:tag",
		describe({
			errors: [{ code: "GUILD_NOT_FOUND", status: 404 }],
			response: guildDetailSchema,
			summary: "Guild page",
			tags: ["guilds"],
		}),
		validate("param", tagParam),
		async (c) => {
			const user = c.get("user");
			const detail = await getGuildDetail(
				c.req.valid("param").tag,
				user ? { id: user.id, role: user.role as string | null } : null
			);
			return c.json(detail);
		}
	)
	.patch(
		"/:tag",
		describe({
			errors: [{ code: "GUILD_LEVEL_TOO_LOW", status: 403 }],
			response: guildOkSchema,
			summary: `Change guild settings (${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("edit"),
		idempotent(),
		validate("param", tagParam),
		validate("json", updateGuildSchema),
		async (c) => {
			await updateGuild(
				actorOf(c),
				c.req.valid("param").tag,
				c.req.valid("json")
			);
			return c.json(ok);
		}
	)
	.delete(
		"/:tag",
		describe({
			response: guildOkSchema,
			summary: `Disband the guild (${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("disband", 10),
		idempotent(),
		validate("param", tagParam),
		async (c) => {
			await disbandGuild(actorOf(c), c.req.valid("param").tag);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/join",
		describe({
			errors: [
				{ code: "ALREADY_IN_GUILD", status: 409 },
				{ code: "GUILD_FULL", status: 409 },
				{ code: "GUILD_INVITE_ONLY", status: 403 },
				{ code: "GUILD_REQUEST_LIMIT", status: 409 },
			],
			response: guildJoinResultSchema,
			summary: "Join, accept an invite, or ask to join",
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("join"),
		idempotent(),
		validate("param", tagParam),
		async (c) => c.json(await joinGuild(actorOf(c), c.req.valid("param").tag))
	)
	.delete(
		"/:tag/pending",
		describe({
			response: guildOkSchema,
			summary: "Withdraw my request or decline my invite",
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("pending"),
		idempotent(),
		validate("param", tagParam),
		async (c) => {
			await dropOwnPending(actorOf(c), c.req.valid("param").tag);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/leave",
		describe({
			errors: [{ code: "OWNER_CANNOT_LEAVE", status: 409 }],
			response: guildOkSchema,
			summary: "Leave the guild",
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("leave"),
		idempotent(),
		validate("param", tagParam),
		async (c) => {
			await leaveGuild(actorOf(c), c.req.valid("param").tag);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/invites",
		describe({
			errors: [
				{ code: "PLAYER_NOT_FOUND", status: 404 },
				{ code: "PLAYER_IN_GUILD", status: 409 },
				{ code: "GUILD_INVITE_LIMIT", status: 409 },
				{ code: "PLAYER_INVITE_LIMIT", status: 409 },
				{ code: "GUILD_INVITE_COOLDOWN", status: 409 },
				{ code: "GUILD_INVITE_RATE_LIMITED", status: 429 },
			],
			response: inviteResult,
			summary: `Invite a player (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("invite"),
		idempotent(),
		validate("param", tagParam),
		validate("json", guildInviteSchema),
		async (c) =>
			c.json(
				await invitePlayer(
					actorOf(c),
					c.req.valid("param").tag,
					c.req.valid("json").steamId
				)
			)
	)
	.delete(
		"/:tag/invites/:userId",
		describe({
			response: guildOkSchema,
			summary: `Revoke an invite (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("invite"),
		idempotent(),
		validate("param", memberParam),
		async (c) => {
			const { tag, userId } = c.req.valid("param");
			await revokeInvite(actorOf(c), tag, userId);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/requests/:userId/accept",
		describe({
			errors: [
				{ code: "REQUEST_NOT_FOUND", status: 404 },
				{ code: "GUILD_FULL", status: 409 },
			],
			response: guildOkSchema,
			summary: `Accept a join request (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("requests"),
		idempotent(),
		validate("param", memberParam),
		async (c) => {
			const { tag, userId } = c.req.valid("param");
			await acceptRequest(actorOf(c), tag, userId);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/requests/:userId/decline",
		describe({
			response: guildOkSchema,
			summary: `Decline a join request (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("requests"),
		idempotent(),
		validate("param", memberParam),
		async (c) => {
			const { tag, userId } = c.req.valid("param");
			await declineRequest(actorOf(c), tag, userId);
			return c.json(ok);
		}
	)
	.put(
		"/:tag/members/:userId/rank",
		describe({
			errors: [
				{ code: "MEMBER_NOT_FOUND", status: 404 },
				{ code: "CANNOT_CHANGE_OWNER_RANK", status: 400 },
			],
			response: guildOkSchema,
			summary: `Promote or demote a member (${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("rank"),
		idempotent(),
		validate("param", memberParam),
		validate("json", guildRankSchema),
		async (c) => {
			const { tag, userId } = c.req.valid("param");
			await setMemberRank(actorOf(c), tag, userId, c.req.valid("json").rank);
			return c.json(ok);
		}
	)
	.delete(
		"/:tag/members/:userId",
		describe({
			errors: [
				{ code: "MEMBER_NOT_FOUND", status: 404 },
				{ code: "CANNOT_KICK_SELF", status: 400 },
				{ code: "GUILD_RANK_TOO_LOW", status: 403 },
			],
			response: guildOkSchema,
			summary: `Remove a member (${RANK.owner}, ${RANK.officer})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("kick"),
		idempotent(),
		validate("param", memberParam),
		async (c) => {
			const { tag, userId } = c.req.valid("param");
			await kickMember(actorOf(c), tag, userId);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/transfer",
		describe({
			errors: [
				{ code: "MEMBER_NOT_FOUND", status: 404 },
				{ code: "ALREADY_OWNER", status: 400 },
				{ code: "CANNOT_TRANSFER_TO_SELF", status: 400 },
				{ code: "MEMBER_BANNED", status: 409 },
			],
			response: guildOkSchema,
			summary: `Hand the guild over (${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("transfer", 10),
		idempotent(),
		validate("param", tagParam),
		validate("json", guildTransferSchema),
		async (c) => {
			await transferOwnership(
				actorOf(c),
				c.req.valid("param").tag,
				c.req.valid("json").userId
			);
			return c.json(ok);
		}
	);
