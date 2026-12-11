// The in-game birthday tag follows the clock. The `profile` section's
// `birthday` flag (./foundation.ts) turns on at the player's own midnight and
// off at the next one without any database write, so the rev watcher never
// sees it and a player who stays connected would keep yesterday's flag until
// they reconnect. Job `game-birthday-revs` (every 15 minutes, jobs/pkg-game.ts)
// bumps the `profile` rev of players in game whose flag flipped since the
// previous runs; their servers then refetch the section (no plugin change, no
// per-message server call). Website edits of the birthday or the time zone
// reach the game through the rev watch in ./foundation.ts.
import { GamePresenceModel, ProfileModel } from "@hype/db";
import type { StoredBirthday } from "../../core/birthday";
import {
	BIRTHDAY_PROJECTION,
	birthdayCandidates,
	birthdayDaysFilter,
	isBirthdayToday,
} from "../../core/birthday";
import { bulkBumpRevs, revFromDate } from "./revs";

/** How often the job runs (time zones change date on the quarter hour). */
export const BIRTHDAY_REV_PERIOD_MS = 15 * 60_000;
/** Two periods back, so one missed run loses no flip (a repeated `$max` bump is harmless). */
const LOOK_BACK_MS = 2 * BIRTHDAY_REV_PERIOD_MS;

interface BirthdayRow {
	birthday?: StoredBirthday | null;
	settings?: { timezone?: string | null } | null;
	steamId: string;
}

/**
 * Bumps the `profile` rev of every player with an open game session whose
 * birthday flag differs between `now` and the look-back. Returns how many
 * players were bumped.
 */
export async function bumpBirthdayFlips(now = new Date()): Promise<number> {
	const before = new Date(now.getTime() - LOOK_BACK_MS);
	const days = new Map<string, { day: number; month: number }>();
	for (const c of [...birthdayCandidates(before), ...birthdayCandidates(now)]) {
		days.set(`${c.month}-${c.day}`, c);
	}
	const live = await GamePresenceModel.distinct("steamId", { endedAt: null });
	if (live.length === 0) {
		return 0;
	}
	const rows = await ProfileModel.find({
		...birthdayDaysFilter([...days.values()]),
		steamId: { $in: live },
	})
		.select({ steamId: 1, ...BIRTHDAY_PROJECTION })
		.lean<BirthdayRow[]>();
	const rev = revFromDate(now);
	const bumps = new Map<string, Map<string, string>>();
	for (const row of rows) {
		if (isBirthdayToday(row, now) !== isBirthdayToday(row, before)) {
			bumps.set(row.steamId, new Map([["profile", rev]]));
		}
	}
	await bulkBumpRevs(bumps);
	return bumps.size;
}
