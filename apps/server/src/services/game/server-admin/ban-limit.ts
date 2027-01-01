// server-admin: from which session a staff member may ban in game, and how many
// bans one staff member may issue in an hour.
// It guards against a stolen server token, so only bans sent by a game server
// count: the bans the same staff member sets on the website or in the
// community Discord never use it up.
import { GameEventModel, GamePresenceModel } from "@hype/db";
import {
	ADMIN_ACTOR_MIN_SESSION_SECONDS,
	ADMIN_BANS_PER_ACTOR_PER_HOUR,
	ADMIN_FRESH_ACTOR_BANS_PER_HOUR,
	ADMIN_FRESH_ACTOR_SERVER_BANS_PER_HOUR,
	adminBan,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";

const HOUR_MS = 3_600_000;

/** In-game bans of the last hour before the event, by one actor or from one server. */
async function recentBans(
	ctx: EventCtx,
	of: { steamId: string } | { serverId: EventCtx["server"]["_id"] }
): Promise<number> {
	const at = ctx.occurredAt.getTime();
	return await GameEventModel.countDocuments({
		// The event being handled is stored already.
		_id: { $ne: ctx.gameEventId },
		class: adminBan.class,
		occurredAt: { $gte: new Date(at - HOUR_MS) },
		// For the index only: an event arrives at most minutes before its time.
		receivedAt: { $gte: new Date(at - 2 * HOUR_MS) },
		status: "applied",
		type: adminBan.type,
		...of,
	}).session(ctx.session);
}

/**
 * True when an actor who only just joined may still give this ban: an admin who
 * joins to remove a cheater bans at once (#5086), but a stolen server token,
 * which can open a session for any staff member, gets a few bans an hour.
 */
async function freshActorMayBan(
	ctx: EventCtx,
	actorSteamId: string
): Promise<boolean> {
	const byActor = await recentBans(ctx, { steamId: actorSteamId });
	if (byActor >= ADMIN_FRESH_ACTOR_BANS_PER_HOUR) {
		return false;
	}
	const onServer = await recentBans(ctx, { serverId: ctx.server._id });
	return onServer < ADMIN_FRESH_ACTOR_SERVER_BANS_PER_HOUR;
}

/** Refuses the event of an actor who issued too many in-game bans lately. */
async function assertUnderBanLimit(
	ctx: EventCtx,
	actorSteamId: string
): Promise<void> {
	const recent = await recentBans(ctx, { steamId: actorSteamId });
	if (recent >= ADMIN_BANS_PER_ACTOR_PER_HOUR) {
		ctx.reject("RATE_LIMITED", "Too many in-game bans by this actor");
	}
}

/**
 * Presence alone does not prove a staff actor (any token can emit
 * `session.start`): the actor's session on this server must already be
 * established (not opened in the same breath as the ban), and one actor may
 * only issue a few in-game bans per hour. `freshBan`: the
 * event is a plain ban, of which someone who only just joined may give one.
 * A session that ended since counts: a ban held during an outage arrives after
 * the sweep closed it (#6804), and `checkPresence` refused an event that is
 * not from within its session.
 */
export async function assertActorEstablished(
	ctx: EventCtx,
	actor: { steamId: string },
	freshBan = false
): Promise<void> {
	const at = ctx.occurredAt.getTime();
	const presence = await GamePresenceModel.findOne({
		serverId: ctx.server._id,
		sessionId: ctx.sessionId,
	})
		.select({ startedAt: 1 })
		.sort({ startedAt: 1 })
		.session(ctx.session)
		.lean();
	const established =
		presence !== null &&
		presence.startedAt.getTime() <= at - ADMIN_ACTOR_MIN_SESSION_SECONDS * 1000;
	const allowed =
		established ||
		(freshBan &&
			presence !== null &&
			(await freshActorMayBan(ctx, actor.steamId)));
	if (!allowed) {
		ctx.reject(
			"ACTOR_NOT_ESTABLISHED",
			"Staff actions need the actor connected for a few minutes"
		);
	}
	await assertUnderBanLimit(ctx, actor.steamId);
}
