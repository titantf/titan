// What one report of the game adds to the player's season (#4611): the stats,
// the amounts, the play time and the XP are parts of the same `season_players`
// row. While `counters.delta` runs, the stats wait here, and are saved with the
// XP of the same report, or at its end when it brings no XP. So a report writes
// the row once instead of once for each part.
//
// Nothing is kept from one event to the next: the stats belong to the context
// of one run of the event's transaction. A run that fails takes them with it,
// and the next run counts them again. Everywhere else they are saved at once.
import type { SeasonStatKey } from "@hype/db";

import {
	addSeasonStats,
	countsForSeason,
	seasonXpTime,
} from "../../progression/seasons/xp";
import type { EventCtx } from "./registry";
import type { ObjectId } from "./types";

type SeasonStats = Partial<Record<SeasonStatKey, number>>;

const waiting = new WeakMap<EventCtx, SeasonStats>();

/** From here on the stats of this event wait for `saveSeasonStats`. */
export function holdSeasonStats(ctx: EventCtx): void {
	waiting.set(ctx, {});
}

async function save(ctx: EventCtx, inc: SeasonStats): Promise<void> {
	const { steamId, userId } = ctx;
	if (!(steamId && userId)) {
		return;
	}
	await addSeasonStats({
		inc,
		// The same rule as the season XP: a finished season does not change.
		now: seasonXpTime(ctx.occurredAt, ctx.receivedAt),
		session: ctx.session,
		steamId,
		userId,
	});
}

/** Add game stats of the event's player to their season. */
export async function countSeasonStats(
	ctx: EventCtx,
	inc: SeasonStats
): Promise<void> {
	const held = waiting.get(ctx);
	if (!held) {
		await save(ctx, inc);
		return;
	}
	for (const [name, value] of Object.entries(inc)) {
		const key = name as SeasonStatKey;
		if (countsForSeason(value)) {
			held[key] = (held[key] ?? 0) + value;
		}
	}
}

/**
 * The waiting stats of `userId`, for the season XP of the same event to take
 * along. Undefined for other players: only the event's own player has any.
 */
export const heldSeasonStats = (
	ctx: EventCtx,
	userId: ObjectId
): SeasonStats | undefined =>
	String(ctx.userId) === String(userId) ? waiting.get(ctx) : undefined;

/** The season XP took the stats along; later ones wait again. */
export function seasonStatsTaken(ctx: EventCtx): void {
	if (waiting.has(ctx)) {
		waiting.set(ctx, {});
	}
}

/** Save what no season XP took along; later stats are saved at once. */
export async function saveSeasonStats(ctx: EventCtx): Promise<void> {
	const held = waiting.get(ctx);
	waiting.delete(ctx);
	if (held) {
		await save(ctx, held);
	}
}
