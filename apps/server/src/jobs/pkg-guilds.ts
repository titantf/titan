// Work package: guilds - keep the leaderboard totals (sum of the members'
// XP and play time) current. Membership changes refresh their guild at
// once; this catches up with XP and play time earned in game. Also closes
// ended guild contract weeks (services/guilds/contracts.ts) and scores and
// places them (services/guilds/week-scores.ts), then settles and pairs guild
// rivals (services/guilds/rivals.ts). Every minute the guild XP the members
// earned is added to their guild and new levels are paid
// (services/guilds/xp-apply.ts). Guild land whose upkeep ran out goes back on
// sale, after a reminder (services/farm/guild-plots.ts), and robots raid the
// rest once a day (services/farm/raids.ts).

import { Failures } from "../lib/failures";
import { runGuildLandUpkeep } from "../services/farm/guild-plots";
import { runFarmRaids } from "../services/farm/raids";
import { closeEndedGuildContractWeeks } from "../services/guilds/contract-weeks";
import { runGuildRivals } from "../services/guilds/rivals";
import { refreshStaleGuilds } from "../services/guilds/stats";
import { scoreGuildWeeks } from "../services/guilds/week-scores";
import { applyGuildXp, payGuildLevels } from "../services/guilds/xp-apply";
import { defineJob, type Job } from "./types";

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

/**
 * Freeze the bars of guild contract weeks that have ended, so last week's
 * results are fixed soon after Monday 00:00 UTC (the results page also
 * closes its own week on first read). It runs from a minute past, because a
 * week stays open that long for late points (GUILD_WEEK_GRACE_MS). Then score the closed weeks that have
 * no score yet and give each guild its place once all are in. Once last
 * week is final, settle its rivalries and pair this week's rivals. A guild
 * whose week cannot be closed does not stop the others.
 */
const guildContractWeeks = defineJob({
	name: "guild-contract-weeks",
	partFailed:
		"The week of some guilds could not be closed, so their results and Rival Cups wait. The site tries again every 10 minutes.",
	async run(ctx) {
		const now = Date.now();
		const { closed, failed } = await closeEndedGuildContractWeeks(
			now,
			ctx.signal
		);
		const { placed, scored } = await scoreGuildWeeks(now, ctx.signal);
		const { matched, settled } = await runGuildRivals(now);
		const counts = { closed, failed, matched, placed, scored, settled };
		ctx.log("closed guild contract weeks", counts);
		return counts;
	},
	schedule: "1-59/10 * * * *",
});

/** Adds the guild XP earned since the last run, then pays new guild levels. */
const guildXp = defineJob({
	name: "guild-xp",
	async run(ctx) {
		const now = new Date();
		// A guild whose XP fails does not hold back the rewards of the others.
		const failures = new Failures();
		const { guilds, levels } = (await failures.run(
			{ action: "guilds.xp_run_failed" },
			() => applyGuildXp(now, ctx.signal)
		)) ?? { guilds: 0, levels: 0 };
		const { members } = await payGuildLevels(now, ctx.signal);
		const counts = { guilds, levels, paid: members };
		if (guilds > 0 || members > 0) {
			ctx.log("added guild XP", counts);
		}
		failures.throwIfAny(
			"step of the guild XP failed: see the log for the guilds"
		);
		return counts;
	},
	schedule: "* * * * *",
});

/**
 * Reminds the officers of guild land that has to be paid soon and puts land
 * nobody paid for back on sale. Land is free the moment its time is up; this
 * only tells the guild and clears the row.
 */
const guildLand = defineJob({
	name: "guild-land",
	async run(ctx) {
		const counts = await runGuildLandUpkeep(new Date());
		if (counts.freed > 0 || counts.reminded > 0) {
			ctx.log("guild land upkeep", counts);
		}
		return counts;
	},
	schedule: "*/10 * * * *",
});

/** Opens the day's raids on guild land and settles those that are over. */
const farmRaids = defineJob({
	name: "farm-raids",
	onTheMinute: true,
	async run(ctx) {
		const counts = await runFarmRaids(new Date());
		if (counts.opened > 0 || counts.settled > 0) {
			ctx.log("raids on guild land", counts);
		}
		return counts;
	},
	schedule: "*/5 * * * *",
});

export const guildsJobs: Job[] = [
	guildStats,
	guildContractWeeks,
	guildXp,
	guildLand,
	farmRaids,
];
