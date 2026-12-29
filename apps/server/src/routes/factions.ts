// Work package: factions (player clans). Mounted at /api/factions by ./index.ts.
//
//   GET    /                                  leaderboard (public; ?page&limit&q)
//   GET    /me                                my membership, invites, requests (user)
//   POST   /                                  create (user in no faction)
//   GET    /:tag                              faction page (public; viewer fields when signed in)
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
// Rank checks happen in services/factions/guards.ts against the actor's
// member row inside each transaction; this file only resolves who is asking.
import {
	createFactionSchema,
	factionDetailSchema,
	factionInviteSchema,
	factionJoinResultSchema,
	factionOkSchema,
	factionPageSchema,
	factionRankSchema,
	factionSummarySchema,
	factionTagSchema,
	factionTransferSchema,
	myFactionsSchema,
	staffFactionDisbandSchema,
	staffFactionRenameSchema,
	updateFactionSchema,
} from "@hype/contracts/factions";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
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
import { successLimit } from "../lib/success-limit";
import { toSummary } from "../services/factions/dto";
import type { FactionActor } from "../services/factions/guards";
import {
	acceptRequest,
	createFaction,
	declineRequest,
	dropOwnPending,
	invitePlayer,
	joinFaction,
	revokeInvite,
	updateFaction,
} from "../services/factions/membership";
import {
	disbandFaction,
	kickMember,
	leaveFaction,
	setMemberRank,
	transferOwnership,
} from "../services/factions/ranks";
import {
	getFactionDetail,
	getMyFactions,
	leaderboardPosition,
	listFactions,
} from "../services/factions/read";
import {
	staffDisbandFaction,
	staffRenameFaction,
} from "../services/factions/staff";
import { FACTION_LIST_CACHE } from "../services/factions/stats";
import { cached } from "../services/stats/cache";

const tagParam = z.object({ tag: factionTagSchema });
const memberParam = z.object({ tag: factionTagSchema, userId: objectId });
const idParam = z.object({ id: objectId });
const listQuery = pageQuerySchema.extend({
	q: z.string().trim().max(32).optional(),
});
const inviteResult = z.object({ status: z.enum(["invited", "joined"]) });

/** Leaderboard pages are cached in-process this long (writers clear them). */
const LIST_TTL_MS = 30_000;

/** Who is acting: the signed-in user with their profile's SteamID and name. */
function actorOf(c: Context<AppEnv>): FactionActor {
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
	rateLimit({ key: `factions.${key}`, max, windowMs: 60_000 });

/* ---------------------------------- staff --------------------------------- */

const staffRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	/** PATCH /api/factions/admin/:id { name?, tag?, reason } (mod): rename a faction. */
	.patch(
		"/:id",
		describe({
			errors: [
				{ code: "FACTION_NOT_FOUND", status: 404 },
				{ code: "FACTION_TAG_TAKEN", status: 409 },
				{ code: "FACTION_NAME_TAKEN", status: 409 },
			],
			response: z.object({ faction: factionSummarySchema }),
			summary: "Rename a faction (staff)",
			tags: ["factions"],
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffFactionRenameSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const faction = await staffRenameFaction(
				staffActorOf(c),
				id,
				c.req.valid("json")
			);
			return c.json({
				faction: toSummary(faction, await leaderboardPosition(faction)),
			});
		}
	)
	/** DELETE /api/factions/admin/:id { reason } (admin): disband a faction. */
	.delete(
		"/:id",
		describe({
			errors: [{ code: "FACTION_NOT_FOUND", status: 404 }],
			response: factionOkSchema,
			summary: "Disband a faction (staff)",
			tags: ["factions"],
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffFactionDisbandSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await staffDisbandFaction(
				staffActorOf(c),
				id,
				c.req.valid("json").reason
			);
			return c.json(ok);
		}
	);

/* --------------------------------- players -------------------------------- */

export const factionsRoutes = new Hono<AppEnv>()
	.route("/admin", staffRoutes)
	.get(
		"/",
		describe({
			response: factionPageSchema,
			summary: "Faction leaderboard (by total XP)",
			tags: ["factions"],
		}),
		validate("query", listQuery),
		async (c) => {
			const query = c.req.valid("query");
			const page = parsePage(query, { defaultLimit: 25 });
			const result = query.q
				? await listFactions(page, query.q)
				: await cached(
						`${FACTION_LIST_CACHE}${page.page}:${page.limit}`,
						LIST_TTL_MS,
						() => listFactions(page)
					);
			cacheFor(c, 30);
			return c.json(result);
		}
	)
	.get(
		"/me",
		describe({
			response: myFactionsSchema,
			summary: "My faction, invites and requests",
			tags: ["factions"],
		}),
		requireUser,
		async (c) => c.json(await getMyFactions(currentUser(c).id))
	)
	.post(
		"/",
		describe({
			errors: [
				{ code: "ALREADY_IN_FACTION", status: 409 },
				{ code: "FACTION_TAG_TAKEN", status: 409 },
				{ code: "FACTION_NAME_TAKEN", status: 409 },
			],
			response: z.object({ faction: factionSummarySchema }),
			status: 201,
			summary: "Create a faction",
			tags: ["factions"],
		}),
		requireUser,
		successLimit({ key: "factions.create", max: 5, windowMs: 3_600_000 }),
		idempotent(),
		validate("json", createFactionSchema),
		async (c) => {
			const faction = await createFaction(actorOf(c), c.req.valid("json"));
			return c.json(
				{ faction: toSummary(faction, await leaderboardPosition(faction)) },
				201
			);
		}
	)
	.get(
		"/:tag",
		describe({
			errors: [{ code: "FACTION_NOT_FOUND", status: 404 }],
			response: factionDetailSchema,
			summary: "Faction page",
			tags: ["factions"],
		}),
		validate("param", tagParam),
		async (c) => {
			const user = c.get("user");
			const detail = await getFactionDetail(
				c.req.valid("param").tag,
				user ? { id: user.id, role: user.role as string | null } : null
			);
			return c.json(detail);
		}
	)
	.patch(
		"/:tag",
		describe({
			response: factionOkSchema,
			summary: "Change faction settings (owner)",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("edit"),
		idempotent(),
		validate("param", tagParam),
		validate("json", updateFactionSchema),
		async (c) => {
			await updateFaction(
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
			response: factionOkSchema,
			summary: "Disband the faction (owner)",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("disband", 10),
		idempotent(),
		validate("param", tagParam),
		async (c) => {
			await disbandFaction(actorOf(c), c.req.valid("param").tag);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/join",
		describe({
			errors: [
				{ code: "ALREADY_IN_FACTION", status: 409 },
				{ code: "FACTION_FULL", status: 409 },
				{ code: "FACTION_INVITE_ONLY", status: 403 },
				{ code: "FACTION_REQUEST_LIMIT", status: 409 },
			],
			response: factionJoinResultSchema,
			summary: "Join, accept an invite, or ask to join",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("join"),
		idempotent(),
		validate("param", tagParam),
		async (c) => c.json(await joinFaction(actorOf(c), c.req.valid("param").tag))
	)
	.delete(
		"/:tag/pending",
		describe({
			response: factionOkSchema,
			summary: "Withdraw my request or decline my invite",
			tags: ["factions"],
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
			response: factionOkSchema,
			summary: "Leave the faction",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("leave"),
		idempotent(),
		validate("param", tagParam),
		async (c) => {
			await leaveFaction(actorOf(c), c.req.valid("param").tag);
			return c.json(ok);
		}
	)
	.post(
		"/:tag/invites",
		describe({
			errors: [
				{ code: "PLAYER_NOT_FOUND", status: 404 },
				{ code: "PLAYER_IN_FACTION", status: 409 },
				{ code: "FACTION_INVITE_LIMIT", status: 409 },
			],
			response: inviteResult,
			summary: "Invite a player (officer, owner)",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("invite"),
		idempotent(),
		validate("param", tagParam),
		validate("json", factionInviteSchema),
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
			response: factionOkSchema,
			summary: "Revoke an invite (officer, owner)",
			tags: ["factions"],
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
				{ code: "FACTION_FULL", status: 409 },
			],
			response: factionOkSchema,
			summary: "Accept a join request (officer, owner)",
			tags: ["factions"],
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
			response: factionOkSchema,
			summary: "Decline a join request (officer, owner)",
			tags: ["factions"],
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
			response: factionOkSchema,
			summary: "Promote or demote a member (owner)",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("rank"),
		idempotent(),
		validate("param", memberParam),
		validate("json", factionRankSchema),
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
				{ code: "FACTION_RANK_TOO_LOW", status: 403 },
			],
			response: factionOkSchema,
			summary: "Remove a member (owner, officer)",
			tags: ["factions"],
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
			response: factionOkSchema,
			summary: "Hand the faction over (owner)",
			tags: ["factions"],
		}),
		requireUser,
		mutationLimit("transfer", 10),
		idempotent(),
		validate("param", tagParam),
		validate("json", factionTransferSchema),
		async (c) => {
			await transferOwnership(
				actorOf(c),
				c.req.valid("param").tag,
				c.req.valid("json").userId
			);
			return c.json(ok);
		}
	);
