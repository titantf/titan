// Play time the advent calendar reads. Nothing here writes.
//
// "Played today" is the `GamePlaytimeDay` bucket of the player's UTC day
// (`game_playtime_days`, unique on { steamId, day }): the game plugin adds
// seconds every 10 s and flushes them about every 15 s, and the server files
// them under the UTC day it received them (services/game/players-chat/
// playtime.ts). So the number is usually under a minute behind the game.
// Time flagged AFK is a subset of the total and does not count here, the same
// as for the gems and lucky coins a player earns by playing.
//
// "Total play" is `ServerPlaytime.total` (`server_playtimes`, legacy
// `mostactive`): every second ever spent on a Titan server.
import { GamePlaytimeDayModel, ServerPlaytimeModel } from "@hype/db";

interface DayRow {
	afk?: number;
	day: string;
	total?: number;
}

/** Seconds of a day bucket that count: connected and not AFK. */
export const activeSeconds = (row: { afk?: number; total?: number }): number =>
	Math.max(0, (row.total ?? 0) - (row.afk ?? 0));

/** Active seconds per UTC day for the given days (missing day = 0). */
export async function playedOn(
	steamId: string,
	days: readonly string[]
): Promise<Map<string, number>> {
	const wanted = [...new Set(days)];
	const out = new Map<string, number>(wanted.map((day) => [day, 0]));
	if (!steamId || wanted.length === 0) {
		return out;
	}
	const rows = await GamePlaytimeDayModel.find(
		{ day: { $in: wanted }, steamId },
		{ afk: 1, day: 1, total: 1 }
	).lean<DayRow[]>();
	for (const row of rows) {
		out.set(row.day, activeSeconds(row));
	}
	return out;
}

/** All-time seconds on Titan servers (0 when the player never joined one). */
export async function totalPlaySeconds(steamId: string): Promise<number> {
	if (!steamId) {
		return 0;
	}
	const row = await ServerPlaytimeModel.findOne(
		{ steamId },
		{ total: 1 }
	).lean<{ total?: number }>();
	return Math.max(0, row?.total ?? 0);
}
