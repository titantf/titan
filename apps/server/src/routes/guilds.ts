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
//   POST   /:tag/requests/:userId/accept      accept request (officer, owner)
//   POST   /:tag/requests/:userId/decline     decline request (officer, owner)
//   PUT    /:tag/members/:userId/rank         promote / demote (owner)
//   DELETE /:tag/members/:userId              kick (owner: officers + members; officer: members)
//   POST   /:tag/transfer                     hand over ownership (owner)
//   PATCH  /admin/:id                         staff rename (mod)
//   DELETE /admin/:id                         staff disband (admin)
//
// Rank checks happen in services/guilds (guards.ts, used by membership.ts and
// ranks.ts) against the actor's member row inside each transaction; this file
// only resolves who is asking.
import {
	createGuildSchema,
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
	staffGuildDisbandSchema,
	staffGuildRenameSchema,
	updateGuildSchema,
} from "@hype/contracts/guilds";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import {
	cacheFor,
	currentProfile,
	currentUser,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import { toSummary } from "../services/guilds/dto";
import type { GuildActor } from "../services/guilds/guards";
import {
	acceptRequest,
	createGuild,
	declineRequest,
	dropOwnPending,
	invitePlayer,
	joinGuild,
	revokeInvite,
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
import { staffDisbandGuild, staffRenameGuild } from "../services/guilds/staff";
import { GUILD_LIST_CACHE } from "../services/guilds/stats";
import { cached } from "../services/stats/cache";

const tagParam = z.object({ tag: guildTagSchema });
const memberParam = z.object({ tag: guildTagSchema, userId: objectId });
const idParam = z.object({ id: objectId });
const listQuery = pageQuerySchema.extend({
	q: z.string().trim().max(32).optional(),
});
const inviteResult = z.object({ status: z.enum(["invited", "joined"]) });

/** Leaderboard pages are cached in-process this long (writers clear them). */
const LIST_TTL_MS = 30_000;

/** Who is acting: the signed-in user with their profile's SteamID and name. */
function actorOf(c: Context<AppEnv>): GuildActor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		id: user.id,
		name: profile.name || user.name,
		steamId: profile.steamId,
	};
}

const ok = { ok: true as const };

/** Mutation rate limit per user (abuse guard; normal use is far below it). */
const mutationLimit = (key: string, max = 30) =>
	rateLimit({ key: `guilds.${key}`, max, windowMs: 60_000 });

/* ---------------------------------- staff --------------------------------- */

const staffRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	/** PATCH /api/guilds/admin/:id { name?, tag?, reason } (mod): rename a guild. */
	.patch(
		"/:id",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "GUILD_TAG_TAKEN", status: 409 },
				{ code: "GUILD_NAME_TAKEN", status: 409 },
			],
			response: z.object({ guild: guildSummarySchema }),
			summary: "Rename a guild (staff)",
			tags: ["guilds"],
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffGuildRenameSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const guild = await staffRenameGuild(
				staffActorOf(c),
				id,
				c.req.valid("json")
			);
			return c.json({
				guild: toSummary(guild, await leaderboardPosition(guild)),
			});
		}
	)
	/** DELETE /api/guilds/admin/:id { reason } (admin): disband a guild. */
	.delete(
		"/:id",
		describe({
			errors: [{ code: "GUILD_NOT_FOUND", status: 404 }],
			response: guildOkSchema,
			summary: "Disband a guild (staff)",
			tags: ["guilds"],
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffGuildDisbandSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await staffDisbandGuild(staffActorOf(c), id, c.req.valid("json").reason);
			return c.json(ok);
		}
	);

/* --------------------------------- players -------------------------------- */

export const guildsRoutes = new Hono<AppEnv>()
	.route("/admin", staffRoutes)
	.get(
		"/",
		describe({
			response: guildPageSchema,
			summary: "Guild leaderboard (by total XP)",
			tags: ["guilds"],
		}),
		validate("query", listQuery),
		async (c) => {
			const query = c.req.valid("query");
			const page = parsePage(query, { defaultLimit: 25 });
			const result = query.q
				? await listGuilds(page, query.q)
				: await cached(
						`${GUILD_LIST_CACHE}${page.page}:${page.limit}`,
						LIST_TTL_MS,
						() => listGuilds(page)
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
		rateLimit({ key: "guilds.create", max: 5, windowMs: 3_600_000 }),
		idempotent(),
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
			response: guildOkSchema,
			summary: "Change guild settings (owner)",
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
			summary: "Disband the guild (owner)",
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
			],
			response: inviteResult,
			summary: "Invite a player (officer, owner)",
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
			summary: "Revoke an invite (officer, owner)",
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
			summary: "Accept a join request (officer, owner)",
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
			summary: "Decline a join request (officer, owner)",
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
			summary: "Promote or demote a member (owner)",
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
			summary: "Remove a member (owner, officer)",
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
			],
			response: guildOkSchema,
			summary: "Hand the guild over (owner)",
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
