// Snapshot section `season`: the latest season and the player's season XP
// and level. Deterministic on the database: the season is the latest season
// document (not the wall clock), the XP its `season_players` row.
import { SeasonPlayerModel } from "@hype/db";
import type { SeasonSection } from "@hype/game-contract";
import { progressInLevel, SeasonSectionSchema } from "@hype/game-contract";

import { latestSeason } from "../../progression/seasons/seasons";

const unix = (d: Date) => Math.floor(d.getTime() / 1000);

export async function loadSeasonSection(
	steamId: string
): Promise<SeasonSection | null> {
	const season = await latestSeason();
	if (!season) {
		return null;
	}
	const row = await SeasonPlayerModel.findOne(
		{ season: season.number, steamId },
		{ _id: 0, xp: 1 }
	).lean<{ xp?: number }>();
	const xp = Math.max(0, Math.floor(row?.xp ?? 0));
	const p = progressInLevel(xp);
	return SeasonSectionSchema.parse({
		endsAt: unix(season.endsAt),
		level: p.level,
		number: season.number,
		xp,
		xpForNextLevel: p.xpForNextLevel,
		xpIntoLevel: p.xpIntoLevel,
	});
}
