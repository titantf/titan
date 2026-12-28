// The player's own numbers for the birthday email: all-time hours played
// (the mostactive total the profile shows), level and XP, kills, rounds won
// and the map they have played longest. Real data only: a number that is
// missing or 0 comes back null, and the email leaves that tile out.
import { MapPlayerStatModel, ServerPlaytimeModel } from "@hype/db";

import { type ShownLevelSource, shownLevel } from "../core/shown-level";
import type { BirthdayStats } from "./templates/birthday";

const HOUR = 3600;

/** A whole, positive number, else null (missing, 0, NaN). */
function whole(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return null;
	}
	const n = Math.floor(value);
	return n > 0 ? n : null;
}

export interface BirthdayStatsSource extends ShownLevelSource {
	stats?: { kills?: number | null; roundsWon?: number | null } | null;
	steamId?: string | null;
}

interface MapRow {
	mapName?: string;
	rounds?: number;
	seconds?: number;
}

/** The birthday stat tiles for one player (see BirthdayStats). */
export async function birthdayStats(
	row: BirthdayStatsSource
): Promise<BirthdayStats> {
	const steamId = row.steamId ?? "";
	const [playtime, map] = steamId
		? await Promise.all([
				ServerPlaytimeModel.findOne({ steamId })
					.select({ total: 1 })
					.lean<{ total?: number } | null>(),
				MapPlayerStatModel.findOne({ seconds: { $gt: 0 }, steamId })
					.sort({ seconds: -1 })
					.select({ mapName: 1, rounds: 1, seconds: 1 })
					.lean<MapRow | null>(),
			])
		: [null, null];
	const xp = whole(row.score);
	const level = xp ? shownLevel(row).level : null;
	const mapHours = whole((map?.seconds ?? 0) / HOUR);
	const mapName = map?.mapName?.trim().slice(0, 80) ?? "";
	return {
		hours: whole((playtime?.total ?? 0) / HOUR),
		kills: whole(row.stats?.kills),
		level: level && level > 1 ? level : null,
		roundsWon: whole(row.stats?.roundsWon),
		topMap:
			mapName && mapHours
				? { hours: mapHours, name: mapName, rounds: whole(map?.rounds) }
				: null,
		xp,
	};
}
