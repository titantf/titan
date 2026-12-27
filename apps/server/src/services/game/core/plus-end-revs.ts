// Titan+ ends by the clock, without any database write, so the rev watcher
// never sees it: a player who stays connected would keep a Titan+ look on their
// pet (#366, items/pet-slot.ts), their Titan+ skins and their respawn effect
// (presentation-gamemodes/cosmetics.ts). Job `game-plus-end-revs` (every 5
// minutes, jobs/pkg-game.ts) bumps the `loadout` and `cosmetics` revs of players
// in game whose Titan+ ended since the previous runs; their servers then read
// the sections again. A Titan+ that starts, is longer or is taken away changes
// the profile and goes through the rev watches in ../items/index.ts and
// ../presentation-gamemodes/index.ts.
import { GamePresenceModel, ProfileModel } from "@hype/db";

import { bulkBumpRevs, revFromDate } from "./revs";

/** How often the job runs. */
export const PLUS_END_REV_PERIOD_MS = 5 * 60_000;
/** Two periods back, so one missed run loses no end (a repeated bump is harmless). */
const LOOK_BACK_MS = 2 * PLUS_END_REV_PERIOD_MS;

/** Returns how many players were bumped. */
export async function bumpPlusEnds(now = new Date()): Promise<number> {
	const live = await GamePresenceModel.distinct("steamId", { endedAt: null });
	if (live.length === 0) {
		return 0;
	}
	const rows = await ProfileModel.find(
		{
			plusUntil: { $gt: new Date(now.getTime() - LOOK_BACK_MS), $lte: now },
			steamId: { $in: live },
		},
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	const rev = revFromDate(now);
	await bulkBumpRevs(
		new Map(
			rows.map(({ steamId }) => [
				steamId,
				new Map([
					["cosmetics", rev],
					["loadout", rev],
				]),
			])
		)
	);
	return rows.length;
}
