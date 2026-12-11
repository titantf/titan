// Work package: factions - keep the leaderboard totals (sum of the members'
// XP and play time) current. Membership changes refresh their faction at
// once; this catches up with XP and play time earned in game.

import { refreshStaleFactions } from "../services/factions/stats";
import type { Job } from "./types";
import { defineJob } from "./types";

/** Factions re-summed per run (each reads at most 50 profiles and playtimes). */
const BATCH = 500;

const factionStats = defineJob({
	name: "faction-stats",
	async run(ctx) {
		const refreshed = await refreshStaleFactions(BATCH, ctx.signal);
		ctx.log("refreshed faction totals", { refreshed });
		return { refreshed };
	},
	schedule: "*/10 * * * *",
});

export const factionsJobs: Job[] = [factionStats];
