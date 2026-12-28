// Work package: progression — extra scheduled jobs owned by this package (append here).
import {
	ARCADE_SEED_MIGRATION_ID,
	ARCADE_SIDE_CONTRACTS,
} from "../services/game/challenges-contracts/arcade-contracts-data";
import { seedHalloweenJobsOnce } from "../services/game/challenges-contracts/halloween-contracts";
import { upgradeRankRewardsOnce } from "../services/game/challenges-contracts/rank-contract-rewards";
import { addContractTrophiesOnce } from "../services/game/challenges-contracts/rank-contract-trophies";
import { seedRankContractsOnce } from "../services/game/challenges-contracts/rank-contracts-seed";
import { seedSideContractsOnce } from "../services/game/challenges-contracts/side-contracts-seed";
import { hireSweepJob } from "../services/hire/jobs";
import { partnerXpHeldJob } from "../services/partner-xp/jobs";
import { playerContractsLifecycleJob } from "../services/player-contracts/jobs";
import {
	broadcastRestock,
	restockContracts,
} from "../services/progression/contracts";
import { runSeasonRollover } from "../services/progression/seasons/freeze";
import { runSeasonGoals } from "../services/progression/seasons/goal";
import { syncSeasonPasses } from "../services/progression/seasons/pass";
import { grantSeasonTitles } from "../services/progression/seasons/titles";
import { sponsoredQuestsLifecycleJob } from "../services/sponsored-quests/jobs";
import { defineJob, type Job } from "./types";

/**
 * Legacy: dailyjobs.php (cron with a hardcoded GET key; `?new` restocked only
 * empty contracts). Restock is self-limiting (never exceeds maxQuantity) and
 * the scheduler's Mongo lock prevents overlapping runs, so it is safe to re-run.
 * Manual "new only" restock: POST /api/progression/admin/contracts/restock.
 */
export const restockContractsJob = defineJob({
	catchUp: true,
	name: "restock-contracts",
	onTheMinute: true,
	async run(ctx) {
		// A late run stocks what the scheduled one would have: the same slots
		// (a cut-off run left some) with the same end, so tomorrow's run finds
		// them expired and stocks again.
		const now = ctx.slot ?? ctx.startedAt;
		const result = await restockContracts({
			now,
			runKey: `${ctx.trigger}:${now.toISOString().slice(0, 13)}`,
		});
		const broadcast = await broadcastRestock(ctx.startedAt);
		ctx.log("contracts restocked", { ...result, broadcast });
		return { ...result, broadcast };
	},
	schedule: "0 0 * * *", // daily 00:00 UTC
});

/**
 * The class contract ladder (S Class to 100 Year Quest, two contracts per
 * rank) is written once per database and stocked at once, so class contracts
 * reach the board without a manual deploy step. Contracts that already exist
 * are left as staff left them. A run that had to skip a contract (this
 * database lacks its objective module or reward item) logs what is missing
 * and the next run tries again; after a full run it is a no-op.
 */
export const seedRankContractsJob = defineJob({
	name: "seed-rank-contracts",
	async run(ctx) {
		const now = ctx.startedAt;
		const seed = await seedRankContractsOnce();
		if (!seed) {
			return { done: true, stocked: 0 };
		}
		const stocked =
			seed.createdIds.length > 0
				? (
						await restockContracts({
							contractIds: seed.createdIds,
							now,
							runKey: `rank-seed:${now.toISOString().slice(0, 13)}`,
						})
					).stocked
				: 0;
		const result = {
			created: seed.created,
			done: seed.skipped.length === 0,
			existing: seed.existing.length,
			skipped: seed.skipped,
			stocked,
		};
		ctx.log("class contract ladder seeded", result);
		return result;
	},
	schedule: "7 * * * *", // hourly until every contract exists
});

/**
 * Class contracts pay by the hours a rank takes (#749): moves the ladder
 * contracts that still pay the first ladder's rewards to the new ones (more
 * credits, XP and gems, level-up chests, a name tag from Grand Quest up).
 * Contracts staff changed are left alone and logged. After a full run it is a
 * no-op; a database that lacks a chest item changes nothing and waits.
 */
export const upgradeRankRewardsJob = defineJob({
	name: "upgrade-rank-rewards",
	async run(ctx) {
		const report = await upgradeRankRewardsOnce();
		if (!report) {
			return { done: true };
		}
		const result = { ...report, done: report.lacking.length === 0 };
		ctx.log("class contract rewards upgraded", result);
		return result;
	},
	schedule: "8 * * * *", // hourly until it has run once
});

/**
 * Every class contract gets its own title and name tag (#749, 20 Dec): moves
 * the ladder contracts to their own reward rows and gives both items to
 * players who finished one before (recorded in contract_trophy_grants for the
 * undo, removeContractTrophies). Contracts staff changed are left alone and
 * logged. After a full run it is a no-op.
 */
export const addContractTrophiesJob = defineJob({
	name: "add-contract-trophies",
	async run(ctx) {
		const report = await addContractTrophiesOnce();
		if (!report) {
			return { done: true };
		}
		const result = { ...report, done: report.lacking.length === 0 };
		ctx.log("class contract trophies added", result);
		return result;
	},
	schedule: "9 * * * *", // hourly until it has run once
});

/** A one-time side contract seed as a job that stocks what it created. */
const sideSeedJob = (
	name: string,
	kind: "arcade" | "side",
	seedOnce: () => ReturnType<typeof seedSideContractsOnce>
) =>
	defineJob({
		name,
		async run(ctx) {
			const now = ctx.startedAt;
			const seed = await seedOnce();
			if (!seed) {
				return { done: true, stocked: 0 };
			}
			const stocked =
				seed.createdIds.length > 0
					? (
							await restockContracts({
								contractIds: seed.createdIds,
								now,
								runKey: `${kind}-seed:${now.toISOString().slice(0, 13)}`,
							})
						).stocked
					: 0;
			const result = {
				created: seed.created,
				done: seed.skipped.length === 0,
				existing: seed.existing.length,
				skipped: seed.skipped,
				stocked,
			};
			ctx.log(`${kind} contracts seeded`, result);
			return result;
		},
		schedule: "9 * * * *", // hourly until every contract exists
	});

/**
 * The starting side contracts (one per class, plus Orange and MvM) are
 * written once per database and stocked at once, the same way as the class
 * ladder. Contracts that already exist are left as staff left them; a run
 * that had to skip one logs what is missing and the next run tries again.
 */
export const seedSideContractsJob = sideSeedJob(
	"seed-side-contracts",
	"side",
	() => seedSideContractsOnce()
);

/**
 * The arcade side contracts (#989), the same way, with their own marker: they
 * wait for the arcade law_modules rows (`law-ensure-mode-modules`).
 */
export const seedArcadeContractsJob = sideSeedJob(
	"seed-arcade-contracts",
	"arcade",
	() => seedSideContractsOnce(ARCADE_SIDE_CONTRACTS, ARCADE_SEED_MIGRATION_ID)
);

/**
 * The Halloween jobs (#365: XP potions, robot skeletons, souls) are written
 * once per database with `event: "halloween"`, so restock offers them only
 * during Halloween. Stocked at once when the seed runs inside the holiday.
 */
export const seedHalloweenJobsJob = defineJob({
	name: "seed-halloween-jobs",
	async run(ctx) {
		const now = ctx.startedAt;
		const seed = await seedHalloweenJobsOnce();
		if (!seed) {
			return { done: true, stocked: 0 };
		}
		const stocked =
			seed.createdIds.length > 0
				? (
						await restockContracts({
							contractIds: seed.createdIds,
							now,
							runKey: `halloween-seed:${now.toISOString().slice(0, 13)}`,
						})
					).stocked
				: 0;
		const result = {
			created: seed.created,
			done: seed.missing.length === 0,
			existing: seed.existing.length,
			missing: seed.missing,
			stocked,
		};
		ctx.log("halloween jobs seeded", result);
		return result;
	},
	runOnStart: true,
	schedule: "11 * * * *", // hourly until every job exists
});

/**
 * Seasons (UTC calendar months): opens the current month's season (Season
 * 1 at once when none exists) and freezes every season that ended 10 minutes
 * ago: final standings, the season badges, then the top 100 rewards (paid
 * once), then the season-end titles of those places (#473). Idempotent; a run
 * that stopped halfway is finished by the next one.
 */
export const seasonRolloverJob = defineJob({
	name: "season-rollover",
	onTheMinute: true,
	partFailed:
		"Some players did not get their title for a finished season. It tries again every 5 minutes.",
	async run(ctx) {
		const result = await runSeasonRollover(ctx.startedAt, {
			signal: ctx.signal,
		});
		const titles = await grantSeasonTitles({ signal: ctx.signal });
		ctx.log("seasons rolled over", {
			current: result.current,
			frozen: result.frozen.map((f) => f.season),
			paid: result.paid,
			titles,
		});
		const failed = titles.reduce((sum, season) => sum + season.failed, 0);
		return { ...result, failed, titles };
	},
	schedule: "*/5 * * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * Every season has its own battle pass (#532): opens the running season's pass
 * with its reward track once, and keeps the dates of every season pass equal to
 * its season's, so moving the end of a season moves its pass. Staff can change
 * the pass's rewards, name and picture, or switch it off; that stays.
 */
export const seasonPassJob = defineJob({
	name: "season-pass",
	async run(ctx) {
		const result = await syncSeasonPasses(ctx.startedAt);
		if (result.created !== null || result.moved.length > 0) {
			ctx.log("season battle passes synced", { ...result });
		}
		if (result.missing.length > 0) {
			ctx.log("season battle pass waits for chest items", {
				missing: result.missing,
			});
		}
		return result;
	},
	schedule: "*/5 * * * *",
});

/**
 * The season's community goal (#532): makes it once per season, stamps the
 * milestones everyone reached together, starts the 60% XP boost and pays each
 * player who qualifies one chest per milestone. Safe to run again.
 */
export const seasonGoalJob = defineJob({
	name: "season-goal",
	async run(ctx) {
		const result = await runSeasonGoals(ctx.startedAt, { signal: ctx.signal });
		if (result.opened || result.chests > 0 || result.reached.length > 0) {
			ctx.log("season community goal", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
});

export const progressionJobs: Job[] = [
	restockContractsJob,
	seedRankContractsJob,
	upgradeRankRewardsJob,
	addContractTrophiesJob,
	seedSideContractsJob,
	seedArcadeContractsJob,
	seedHalloweenJobsJob,
	playerContractsLifecycleJob,
	sponsoredQuestsLifecycleJob,
	hireSweepJob,
	seasonRolloverJob,
	seasonPassJob,
	seasonGoalJob,
	partnerXpHeldJob,
];
