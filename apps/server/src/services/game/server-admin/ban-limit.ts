// server-admin: how many in-game bans one staff member may issue in an hour.
// It guards against a stolen server token, so only bans sent by a game server
// count: the bans the same staff member sets on the website or in the
// community Discord never use it up.
import { GameEventModel } from "@hype/db";
import { ADMIN_BANS_PER_ACTOR_PER_HOUR, adminBan } from "@hype/game-contract";

import type { EventCtx } from "../core/registry";

const HOUR_MS = 3_600_000;

/** Refuses the event of an actor who issued too many in-game bans lately. */
export async function assertUnderBanLimit(
	ctx: EventCtx,
	actorSteamId: string
): Promise<void> {
	const at = ctx.occurredAt.getTime();
	const recent = await GameEventModel.countDocuments({
		// The event being handled is stored already.
		_id: { $ne: ctx.gameEventId },
		occurredAt: { $gte: new Date(at - HOUR_MS) },
		// For the index only: an event arrives at most minutes before its time.
		receivedAt: { $gte: new Date(at - 2 * HOUR_MS) },
		status: "applied",
		steamId: actorSteamId,
		type: adminBan.type,
	}).session(ctx.session);
	if (recent >= ADMIN_BANS_PER_ACTOR_PER_HOUR) {
		ctx.reject("RATE_LIMITED", "Too many in-game bans by this actor");
	}
}
