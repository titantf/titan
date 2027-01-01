// Game domain: presentation-gamemodes — scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import { defineJob, type Job } from "../../../jobs/types";
import { Failures } from "../../../lib/failures";
import { grantAllLegendBadges } from "../../legends/badges";
import { runLegendFight } from "../../legends/fight";
import { foldPendingLegends } from "../../legends/fold";
import { runLegendHeals } from "../../legends/heal-tick";
import { payPendingDefeatLoot } from "../../legends/loot-grant";
import { topUpDefeatLootOnce } from "../../legends/loot-topup";
import { settleLegends } from "../../legends/rewards";
import { payLegendTiers } from "../../legends/tiers";
import { nameOldRuns } from "../../stats/old-runs";
import { syncRecordHolders } from "../../titles/record-holder";
import { nameInvalidRuns } from "./mvm-invalid";
import { rateAgain } from "./mvm-rate-again";
import { payOwedStars } from "./mvm-star-rewards";
import { updateStarTimes } from "./mvm-star-times";
import { payWeeklyRanks } from "./mvm-weekly-ranks";
import { retimeRuns } from "./mvm-won-times";
import { restoreRuns } from "./mvm-wronged-runs";

/** What all steps give together; one that fails does not keep back the next. */
async function allSteps(
	action: string,
	steps: Record<string, () => Promise<object>>
): Promise<Record<string, number>> {
	const failures = new Failures();
	const result: Record<string, number> = {};
	for (const [step, work] of Object.entries(steps)) {
		// biome-ignore lint/performance/noAwaitInLoops: in the order they are written
		Object.assign(result, await failures.run({ action, step }, work));
	}
	failures.throwIfAny("steps of the job failed");
	return result;
}

/**
 * `legends-fold` (every 10 min): folds legend pool deltas an interrupted
 * after-commit step left pending (services/legends/fold.ts). The fold runs
 * inline after each commit; this is the backstop. Then the community fight
 * (services/legends/fight.ts): today's orders, their ticks, filled and missed
 * orders, closed votes. A fold that fails does not keep back the fight (#6527).
 */
export const legendsFoldJob = defineJob({
	name: "legends-fold",
	async run(ctx) {
		return await allSteps("legends.fold_step_failed", {
			fold: foldPendingLegends,
			fight: async () => {
				// The community fight (#775): orders and the vote, after the backstop.
				const now = new Date();
				const fight = await runLegendFight(now);
				// Heals (#1002): regen, the escort, counterattack and second wind.
				// Only after the orders: a filled one stops the second wind.
				const heals = await runLegendHeals(now);
				if (fight.filled + fight.missed + fight.votes + heals.healed > 0) {
					ctx.log("legends fight", { ...fight, ...heals });
				}
				return { ...fight, ...heals };
			},
		});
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
		// A banner that fails does not hold back the XP, and the other way round.
		const failures = new Failures();
		const rewards = await failures.run(
			{ action: "legends.rewards_run_failed" },
			() => settleLegends(now)
		);
		const tiers = await failures.run(
			{ action: "legends.tiers_run_failed" },
			() => payLegendTiers(now)
		);
		failures.throwIfAny("steps of the legends' rewards failed");
		const result = {
			...(rewards ?? { bosses: 0, crests: 0, settled: 0 }),
			tiers: tiers ?? 0,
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
 * Then the one-time top-up of the old, small payouts (loot-topup.ts, #1779).
 */
export const legendsLootJob = defineJob({
	name: "legends-loot",
	partFailed:
		"Some players did not get their loot for a beaten legend. It tries again every 5 minutes.",
	async run(ctx) {
		const result = await payPendingDefeatLoot(new Date());
		if (result.paid + result.failed > 0) {
			ctx.log("legends loot", { ...result });
		}
		const topup = await topUpDefeatLootOnce(new Date());
		if (topup) {
			ctx.log("legends loot top-up", { ...topup });
		}
		return {
			...result,
			failed: result.failed + (topup?.failed ?? 0),
			toppedUp: topup?.paid ?? 0,
		};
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
 * `mvm-star-times` (hourly): gives the runs from before the rule "won waves
 * only" their new time (./mvm-won-times.ts, #1443), works out what each MvM
 * mission's recorded ranked clears ask for (./mvm-star-times.ts, #1483), then
 * rates the runs that were finished before their mission had star times
 * (./mvm-rate-again.ts). Last it finds the mission of runs from before the
 * ranked rules (services/stats/old-runs.ts, #1443), and names the reason of
 * runs with cheats from before the reasons (./mvm-invalid.ts, #1831). Runs that
 * are invalid through us count again when they are over (./mvm-wronged-runs.ts).
 * Then the first stars nobody was rewarded for yet are paid (./mvm-star-rewards.ts),
 * also when a step before it failed (#6137).
 */
export const mvmStarTimesJob = defineJob({
	name: "mvm-star-times",
	async run(ctx) {
		const result = await allSteps("mvm.star_times_step_failed", {
			// Each of these needs the one before it.
			ratings: async () => ({
				...(await retimeRuns()),
				...(await updateStarTimes()),
				...(await rateAgain()),
			}),
			oldRuns: nameOldRuns,
			invalidRuns: nameInvalidRuns,
			wrongedRuns: restoreRuns,
			rewards: payOwedStars,
		});
		if (
			Object.entries(result).some(([key, n]) => key !== "missions" && n > 0)
		) {
			ctx.log("mvm star times", { ...result });
		}
		return result;
	},
	schedule: "40 * * * *",
});

/**
 * `mvm-records` (every 10 min): gives the title "Record Holder" to who holds a
 * best time and takes it from who no longer does (services/titles/
 * record-holder.ts), and pays the places of the week that ended on Monday
 * (./mvm-weekly-ranks.ts), #1980. Neither keeps back the other (#6137).
 */
export const mvmRecordsJob = defineJob({
	name: "mvm-records",
	async run(ctx) {
		const now = new Date();
		const result = await allSteps("mvm.records_step_failed", {
			titles: () => syncRecordHolders(now, ctx.signal),
			weeklyRanks: () => payWeeklyRanks(now, ctx.signal),
		});
		if (Object.values(result).some((n) => n > 0)) {
			ctx.log("mvm records", { ...result });
		}
		return result;
	},
	schedule: "6-59/10 * * * *",
});

export const presentationGamemodesGameJobs: Job[] = [
	legendsFoldJob,
	legendsSettleJob,
	legendsLootJob,
	legendsBadgesJob,
	mvmStarTimesJob,
	mvmRecordsJob,
];
