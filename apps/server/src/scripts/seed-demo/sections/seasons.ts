// Seasons (demo data only): two past seasons with frozen standings and
// badges, and the current season with live season XP. Season XP is only
// written by XP grants in production (game servers, EXP packs, the collection
// book): the section calls the same hook, `addSeasonXp`, at instants inside
// each season, then the rollover that freezes the past ones.
import { SeasonModel } from "@hype/db";

import {
	monthIndex,
	monthStartOfIndex,
	seasonName,
} from "../../../services/progression/seasons/clock";
import { runSeasonRollover } from "../../../services/progression/seasons/freeze";
import { addSeasonXp } from "../../../services/progression/seasons/xp";
import type { Seeder } from "../context";
import { rng } from "../context";

/** Past seasons to fake before the current one. */
const PAST = 2;
const HOUR = 3_600_000;

export async function seedSeasons(s: Seeder): Promise<void> {
	const r = rng("seasons");
	const now = new Date();
	const current = monthIndex(now);
	// Demo history: Season 1 opened PAST months ago (production starts at the
	// current month when no season exists).
	if (!(await SeasonModel.exists({ number: 1 }))) {
		const startsAt = monthStartOfIndex(current - PAST);
		await SeasonModel.create({
			endsAt: monthStartOfIndex(current - PAST + 1),
			name: seasonName(1),
			number: 1,
			startsAt,
			status: "active",
		});
	}
	const { players } = s;
	for (let back = PAST; back >= 0; back -= 1) {
		const start = monthStartOfIndex(current - back).getTime();
		// Inside the season: a day after its start (or an hour ago for the current one).
		const at = new Date(back === 0 ? now.getTime() - HOUR : start + 24 * HOUR);
		const active = r.sample(
			players,
			Math.min(players.length, 6 + 3 * (PAST - back))
		);
		for (const p of active) {
			// Heavy-tailed XP: most players reach the level 5 badge or none, a few
			// reach 15, 30 or 50 (5,500 / 36,750 / 130,500 / 343,000 XP).
			const xp = r.chance(0.2) ? r.int(40_000, 360_000) : r.int(300, 30_000);
			await addSeasonXp({ now: at, steamId: p.steamId, userId: p.id, xp });
		}
	}
	const result = await runSeasonRollover(now);
	s.log(
		`seasons: current Season ${result.current}, froze ${result.frozen.map((f) => f.season).join(", ") || "none"}`
	);
}
