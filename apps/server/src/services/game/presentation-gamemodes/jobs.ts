// Game domain: presentation-gamemodes — scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import { defineJob, type Job } from "../../../jobs/types";
import { grantAllLegendBadges } from "../../legends/badges";
import { runLegendFight } from "../../legends/fight";
import { foldPendingLegends } from "../../legends/fold";
import { runLegendHeals } from "../../legends/heal-tick";
import { payPendingDefeatLoot } from "../../legends/loot-grant";
import { settleLegends } from "../../legends/rewards";
import { payLegendTiers } from "../../legends/tiers";
import { updateStarTimes } from "./mvm-star-times";

/**
 * `legends-fold` (every 10 min): folds legend pool deltas an interrupted
 * after-commit step left pending (services/legends/fold.ts). The fold runs
 * inline after each commit; this is the backstop. Then the community fight
 * (services/legends/fight.ts): today's orders, their ticks, filled and missed
 * orders, closed votes.
 */
export const legendsFoldJob = defineJob({
	name: "legends-fold",
	async run(ctx) {
		const folded = await foldPendingLegends();
		// The community fight (#775): orders and the vote, after the backstop.
		const now = new Date();
		const fight = await runLegendFight(now);
		// Heals (#1002): regen, the escort, counterattack and second wind.
		const heals = await runLegendHeals(now);
		if (fight.filled + fight.missed + fight.votes + heals.healed > 0) {
			ctx.log("legends fight", { ...fight, ...heals });
		}
		return { ...folded, ...fight, ...heals };
	},
	schedule: "*/10 * * * *",
});

/**
 * `legends-settle` (hourly): pays the banners of a beaten legend the fold
 * could not pay, and the legends' own banners once their season ended
 * (services/legends/rewards.ts), and the contributor tier XP of legends that
 * fell or got away (services/legends/fight.ts).
 */
export const legendsSettleJob = defineJob({
	name: "legends-settle",
	async run(ctx) {
		const now = new Date();
		const result = {
			...(await settleLegends(now)),
			tiers: await payLegendTiers(now),
		};
		if (result.bosses + result.settled + result.tiers > 0) {
			ctx.log("legends settled", { ...result });
		}
		return result;
	},
	schedule: "27 * * * *",
});

/**
 * `legends-loot` (every 5 min): the defeat loot of every beaten legend not
 * fully paid (services/legends/loot-grant.ts). The final blow starts it at
 * once; this is the retry, and the catch-up for legends beaten before loot.
 */
export const legendsLootJob = defineJob({
	name: "legends-loot",
	async run(ctx) {
		const result = await payPendingDefeatLoot(new Date());
		if (result.paid + result.failed > 0) {
			ctx.log("legends loot", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
});

/**
 * `legends-badges` (every 15 min): each legend's badge for everyone who
 * helped defeat it, the season pool or its robot on a game server
 * (services/legends/badges.ts). The final blow grants at once; this grants
 * robot kills, backfills older defeats, and retries. Recomputed from the
 * ledger and loot and upserted, so a run changes nothing twice.
 */
export const legendsBadgesJob = defineJob({
	name: "legends-badges",
	async run(ctx) {
		const result = await grantAllLegendBadges(new Date());
		if (result.legends > 0) {
			ctx.log("legends badges", { ...result });
		}
		return result;
	},
	schedule: "4-59/15 * * * *",
});

/**
 * `mvm-star-times` (daily, 04:40 UTC): works out each MvM mission's star times
 * again from its recorded ranked clears (./mvm-star-times.ts, #1483). A second
 * run on the same UTC day changes nothing.
 */
export const mvmStarTimesJob = defineJob({
	name: "mvm-star-times",
	async run(ctx) {
		const result = await updateStarTimes();
		if (result.updated > 0) {
			ctx.log("mvm star times", { ...result });
		}
		return result;
	},
	schedule: "40 4 * * *",
});

export const presentationGamemodesGameJobs: Job[] = [
	legendsFoldJob,
	legendsSettleJob,
	legendsLootJob,
	legendsBadgesJob,
	mvmStarTimesJob,
];
