// Per-player counters of the map database: all time (MapPlayerStat) and per
// UTC day (MapPlayerDay, kept 100 days for "top players 30 days").
import { MapPlayerDayModel, MapPlayerStatModel } from "@hype/db";
import type { ClientSession } from "mongoose";

import { dayAt, dayKey, mapKey, opts } from "./keys";

export interface PlayerDelta {
	assists?: number;
	/** Most kills in one life this round (kept as a maximum, all time only). */
	bestLife?: number;
	deaths?: number;
	kills?: number;
	rounds?: number;
	seconds?: number;
	wins?: number;
}

const COUNTERS = [
	"assists",
	"deaths",
	"kills",
	"rounds",
	"seconds",
	"wins",
] as const;

function incOf(delta: PlayerDelta): Record<string, number> {
	const inc: Record<string, number> = {};
	for (const field of COUNTERS) {
		const n = delta[field] ?? 0;
		if (n !== 0) {
			inc[field] = n;
		}
	}
	return inc;
}

/** Add each player's delta to their all-time and today's row (upserted). */
export async function bumpPlayers(
	map: string,
	at: Date,
	deltas: Map<string, PlayerDelta>,
	session: ClientSession | null
): Promise<void> {
	if (deltas.size === 0) {
		return;
	}
	const mapName = mapKey(map);
	const day = dayKey(at);
	const stats = [...deltas].map(([steamId, delta]) => ({
		updateOne: {
			filter: { mapName, steamId },
			update: {
				$inc: incOf(delta),
				$max: { bestLife: delta.bestLife ?? 0, lastPlayedAt: at },
				$min: { firstPlayedAt: at },
			},
			upsert: true,
		},
	}));
	const days = [...deltas].map(([steamId, delta]) => ({
		updateOne: {
			filter: { day, mapName, steamId },
			update: { $inc: incOf(delta), $setOnInsert: { dayAt: dayAt(day) } },
			upsert: true,
		},
	}));
	await MapPlayerStatModel.bulkWrite(stats, {
		...opts(session),
		ordered: true,
	});
	await MapPlayerDayModel.bulkWrite(days, { ...opts(session), ordered: true });
}
