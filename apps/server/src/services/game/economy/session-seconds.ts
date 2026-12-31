// How long a player has been playing, for the supercharge of the XP boosts
// (#319, boosts.ts).
import { GamePresenceModel } from "@hype/db";

import type { XpBoostInput } from "../core/rewards";
import { sessionRowOf } from "../core/session-row";

/**
 * Seconds the REWARD RECIPIENT has been playing without a longer break, on
 * this server and the official ones before it (#319, core/play-run.ts): the event's own session when the recipient is the actor,
 * else the recipient's open session on the calling server (server-scoped
 * team missions and boss rewards have no session of their own).
 */
export async function sessionSeconds(input: XpBoostInput): Promise<number> {
	const { ctx } = input;
	const isActor =
		ctx.sessionId !== null &&
		ctx.userId !== null &&
		String(ctx.userId) === String(input.userId);
	const presence = isActor
		? await sessionRowOf(ctx)
		: await GamePresenceModel.findOne(
				{
					endedAt: null,
					serverId: ctx.server._id,
					startedAt: { $lte: ctx.occurredAt },
					userId: input.userId,
				},
				{ carriedSeconds: 1, startedAt: 1 },
				{ session: ctx.session }
			)
				.sort({ startedAt: -1 })
				.lean();
	if (!presence) {
		return 0;
	}
	const here = ctx.occurredAt.getTime() - presence.startedAt.getTime();
	return (presence.carriedSeconds ?? 0) + Math.max(0, Math.floor(here / 1000));
}
