// Work package: guilds - keep the leaderboard totals (sum of the members'
// XP and play time) current. Membership changes refresh their guild at
// once; this catches up with XP and play time earned in game.

import { refreshStaleGuilds } from "../services/guilds/stats";
import type { Job } from "./types";
import { defineJob } from "./types";

/** Guilds re-summed per run (each reads at most 50 profiles and playtimes). */
const BATCH = 500;

const guildStats = defineJob({
	name: "guild-stats",
	async run(ctx) {
		const refreshed = await refreshStaleGuilds(BATCH, ctx.signal);
		ctx.log("refreshed guild totals", { refreshed });
		return { refreshed };
	},
	schedule: "*/10 * * * *",
});

export const guildsJobs: Job[] = [guildStats];
