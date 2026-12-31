// Work package: challenges. Extra scheduled jobs owned by this package (append here).

import { ensureAotModePacks } from "../services/challenges/aot-mode-packs";
import { ensureAotPacks } from "../services/challenges/aot-packs";
import { ARCADE_PACK } from "../services/challenges/arcade-pack";
import { startLiveSets } from "../services/challenges/auto-start";
import { ensureCampaignPictures } from "../services/challenges/campaign-pictures";
import { bringChristmasBackOnce } from "../services/challenges/christmas-wonderland";
import {
	completeCommunityChallenge,
	refreshCommunityChallenge,
} from "../services/challenges/community";
import { planRunningWeek } from "../services/challenges/community-goal-admin";
import { runOvertime } from "../services/challenges/community-overtime";
import { settleCommunityWeeks } from "../services/challenges/community-payout";
import { ensureCommunityPool } from "../services/challenges/community-pool";
import { ensureFirstStepsPack } from "../services/challenges/first-steps-pack";
import { repairMapChangeOnce } from "../services/challenges/map-change-repair";
import { ensureModeModules } from "../services/challenges/mode-modules";
import { ensureModePacks } from "../services/challenges/mode-packs";
import { carryOverMvmChallenges } from "../services/challenges/mvm-carry-over";
import { ensureMvmPacks } from "../services/challenges/mvm-packs";
import { PET_WEEK } from "../services/challenges/pet-week-pack";
import { priceBattlePassOnce } from "../services/challenges/price-battle-pass";
import { santaHatToPack } from "../services/challenges/santa-hat-to-pack";
import {
	ensureSeasonPack,
	SEASON_PACKS,
} from "../services/challenges/season-pack";
import { ensureSleighPack } from "../services/challenges/sleigh-pack";
import { ensureTitlePacks } from "../services/challenges/title-packs";
import { repairTourStepsOnce } from "../services/challenges/tour-repair";
import { unlockPastPacksOnce } from "../services/challenges/unlock-past";
import { resetSidePanelsOnce } from "../services/game/challenges-contracts/side-panel-backfill";
import { repairSleighCampaignOnce } from "../services/sleigh/campaign-repair";
import { bonusRecheckJob } from "./challenge-bonus-recheck";
import { defineJob, type Job } from "./types";

/**
 * communitychallenge_refresh.php: starts the next weekly community challenge
 * when none is running (weeks end next Wednesday 00:00 UTC). The delayed
 * job queue runs it at the running week's `expiresAt` (jobs/stream/arm-rules.ts),
 * so the next week starts right away; this hourly schedule is the backstop.
 * While a week is running it only looks if its goal can be a better one, once
 * (#1284, planRunningWeek).
 */
export const communityChallengeRefresh = defineJob({
	name: "community-challenge-refresh",
	async run(ctx) {
		const result = await refreshCommunityChallenge();
		ctx.log("refresh", result);
		const replanned = await planRunningWeek();
		if (replanned) {
			ctx.log("goal of the running week", replanned);
		}
		return result;
	},
	schedule: "6 * * * *",
});

/**
 * communitychallenge_complete.php: rewards every participant with a
 * Legendary chest once the current week reaches its goal (once per week).
 * Contributions complete the week inline; this is the backstop sweep. The same
 * for Overtime and its stages (#1970).
 */
const communityChallengeComplete = defineJob({
	name: "community-challenge-complete",
	async run(ctx) {
		const result = await completeCommunityChallenge();
		if (result.completed) {
			ctx.log("completed", result);
		}
		const overtime = await runOvertime({ signal: ctx.signal });
		if (overtime.started || overtime.paid > 0 || overtime.reached > 0) {
			ctx.log("overtime", { ...overtime });
		}
		return { ...result, overtime };
	},
	schedule: "*/10 * * * *",
});

/**
 * Rewards by place (#1406): once a finished week's late points are in, its
 * places are fixed and everyone is paid what their place still earns. A no-op
 * when no finished week is waiting; a run that fails is taken up by the next.
 */
const communityChallengePayout = defineJob({
	name: "community-challenge-payout",
	async run(ctx) {
		const result = await settleCommunityWeeks({
			signal: ctx.signal,
			upMs: process.uptime() * 1000,
		});
		for (const week of result) {
			ctx.log("payout", { ...week });
		}
		return result;
	},
	schedule: "*/10 * * * *",
});

/**
 * Puts the code-defined weekly goals (healing, critical damage: #360) in the
 * pool the refresh job picks from, each one once. A no-op once they exist.
 */
const communityChallengePool = defineJob({
	name: "community-challenge-pool",
	async run(ctx) {
		const result = await ensureCommunityPool();
		if (result.created.length > 0) {
			ctx.log("community pool", result);
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/** The code-defined packs `challenges-ensure-season-pack` puts in place. */
export const CODE_PACKS = [...SEASON_PACKS, ARCADE_PACK, PET_WEEK];

/**
 * Puts the code-defined challenge packs in place (Smissmas: all five pay a
 * year of Titan Plus and Santa Hat 2026; Slender Fortress, #361; the Arcade
 * Campaign, #989; Pet Week, #2592) once each one is on. A no-op for a pack that
 * exists. Every December the campaign of Smissmas Sleigh Run (#2046) is made too.
 */
const ensureSeasonPackJob = defineJob({
	name: "challenges-ensure-season-pack",
	async run(ctx) {
		const results: Awaited<ReturnType<typeof ensureSeasonPack>>[] = [];
		for (const pack of CODE_PACKS) {
			// biome-ignore lint/performance/noAwaitInLoops: packs are put in place one at a time
			const result = await ensureSeasonPack(pack);
			if (
				result.created ||
				result.reason === "switched-on" ||
				result.reason === "missing-modules" ||
				result.reason === "missing-items"
			) {
				ctx.log("season pack", result);
			}
			results.push(result);
		}
		const sleigh = await ensureSleighPack();
		if (sleigh) {
			if (sleigh.created || sleigh.reason !== "exists") {
				ctx.log("season pack", sleigh);
			}
			results.push(sleigh);
		}
		const firstSteps = await ensureFirstStepsPack();
		if (firstSteps.created || firstSteps.reason !== "exists") {
			ctx.log("season pack", firstSteps);
		}
		results.push(firstSteps);
		return results;
	},
	schedule: "*/10 * * * *",
});

/**
 * The MvM missions as normal challenge packs (#1482, #1856): makes the
 * sets and steps of the mission catalogue, hides a set while its mission is
 * out of play, and carries what players finished in the old checklist over to
 * their challenges (never paid again). A no-op once all is in place.
 */
const ensureMvmPacksJob = defineJob({
	name: "challenges-ensure-mvm-packs",
	async run(ctx) {
		const packs = await ensureMvmPacks();
		const changed =
			packs.created.length +
			packs.parked.length +
			packs.unparked.length +
			packs.addedSteps +
			packs.renewedTexts +
			packs.renewedMaps +
			packs.missing.length;
		if (changed > 0) {
			ctx.log("mvm packs", { ...packs });
		}
		const carried = await carryOverMvmChallenges();
		if (carried.rows > 0) {
			ctx.log("old mvm challenges carried over", { ...carried });
		}
		return { carried, packs };
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/**
 * The campaigns that pay titles (#1715): Defeat the Legends, a contract for
 * each Legend of the loaded roster from its first awake day on, and Special
 * Robots. A no-op once all is in place.
 */
const ensureTitlePacksJob = defineJob({
	name: "challenges-ensure-title-packs",
	async run(ctx) {
		const result = await ensureTitlePacks();
		if (result.added + result.parked > 0) {
			ctx.log("title packs", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/**
 * The Attack on Teufort campaign (#1626): a picture for every pack, the steps
 * Medic, Sniper and Spy never had, the five classes that were off, and the
 * packs of the modes the old site had none for. Each part is done once, so
 * what staff change after that stays.
 */
const ensureAotPacksJob = defineJob({
	name: "challenges-ensure-aot-packs",
	async run(ctx) {
		const result = await ensureAotPacks();
		const changed =
			result.added.length +
			result.corrected +
			result.enabled.length +
			result.missing.length +
			result.pictures.length;
		if (changed > 0) {
			ctx.log("aot packs", { ...result });
		}
		const modes = await ensureAotModePacks();
		if (modes.created.length + modes.missing.length > 0) {
			ctx.log("aot mode packs", { ...modes });
		}
		return { ...result, modes };
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/**
 * The old campaigns' own pictures (#2397), where staff set none, and groups and
 * old events whose picture came from another website. A no-op once all is in place.
 */
const ensureCampaignPicturesJob = defineJob({
	name: "challenges-ensure-campaign-pictures",
	async run(ctx) {
		const result = await ensureCampaignPictures();
		if (Object.values(result).some((list) => list.length > 0)) {
			ctx.log("campaign pictures", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/**
 * The campaigns of the special game modes (#1977): makes the missing ones, and
 * hides or shows each one with its mode as the servers' rotations change.
 */
const ensureModePacksJob = defineJob({
	name: "challenges-ensure-mode-packs",
	async run(ctx) {
		const result = await ensureModePacks();
		if (Object.values(result).some((list) => list.length > 0)) {
			ctx.log("mode packs", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/**
 * Santa Hat 2026 is a reward of the Smissmas 2026 pack (#1751): puts it there,
 * gives it once to everyone who had finished the pack, and ends the campaign
 * that counted contracts turned in. A single marker read once it is done.
 */
const santaHatToPackJob = defineJob({
	name: "challenges-santa-hat-to-pack",
	partFailed:
		"Some players did not get the Santa Hat 2026 they earned. It tries again every 10 minutes.",
	async run(ctx) {
		const result = await santaHatToPack(new Date(), ctx.signal);
		if (result) {
			ctx.log("santa hat to the pack", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/10 * * * *",
});

/** Rows in law_modules for the objectives of one game mode. A no-op once they exist. */
const ensureModeModulesJob = defineJob({
	name: "law-ensure-mode-modules",
	async run(ctx) {
		const result = await ensureModeModules();
		if (result.created.length > 0) {
			ctx.log("modules", result);
		}
		return result;
	},
	schedule: "*/10 * * * *",
});

/**
 * Live challenge sets start on their own (#644): every minute, each player on
 * a game server gets the challenges of every enabled, unlocked, unexpired set
 * that has no event code (and whose required sets they finished). Event sets
 * wait for their code. Idempotent: a run with nothing new writes nothing.
 */
const autoStartJob = defineJob({
	name: "challenges-auto-start",
	async run(ctx) {
		const result = await startLiveSets(new Date(), ctx.signal);
		if (result.rows > 0 || result.reenabled > 0) {
			ctx.log("started", { ...result });
		}
		return result;
	},
	schedule: "* * * * *",
});

/**
 * Every past challenge pack can be played again (#751): a one-time step at
 * the first deploy (services/challenges/unlock-past.ts), a single marker read
 * after that. Battle pass packs and disabled packs stay as they are.
 */
const unlockPastPacksJob = defineJob({
	name: "challenges-unlock-past-packs",
	async run(ctx) {
		const result = await unlockPastPacksOnce(new Date());
		if (result) {
			ctx.log("past packs unlocked", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "17 * * * *",
});

/**
 * Christmas Wonderland's five challenges count on Christmas and winter maps
 * (#2000): a one-time step (services/challenges/christmas-wonderland.ts), a
 * single marker read after that.
 */
const christmasWonderlandJob = defineJob({
	name: "challenges-christmas-wonderland",
	async run(ctx) {
		const result = await bringChristmasBackOnce(ctx.startedAt);
		if (result) {
			ctx.log("christmas wonderland is back", {
				changed: result.before.map(({ id }) => id),
				left: result.left,
			});
		}
		return result;
	},
	runOnStart: true,
	schedule: "37 * * * *",
});

/**
 * The Tour of Destruction packs are unlocked with gems (#190, #751): a
 * one-time step at the first deploy (services/challenges/price-battle-pass.ts),
 * a single marker read after that. Who has a pack keeps it.
 */
const priceBattlePassJob = defineJob({
	name: "challenges-price-battle-pass",
	async run(ctx) {
		const priced = await priceBattlePassOnce(new Date());
		if (priced) {
			ctx.log("battle pass packs priced", { priced });
		}
		return priced;
	},
	runOnStart: true,
	schedule: "27 * * * *",
});

/**
 * The side panel is on Auto for everyone who did not pick Manual by hand
 * (#1419). A one-time step at the first deploy
 * (services/game/challenges-contracts/side-panel-backfill.ts), a single marker
 * read after that.
 */
const autoSidePanelsJob = defineJob({
	name: "side-panel-auto-default",
	async run(ctx) {
		const result = await resetSidePanelsOnce(new Date());
		if (result) {
			ctx.log("side panels back on auto", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "47 * * * *",
});

/** A server that is on its way out has stopped long before this. */
const DEPLOY_SECONDS = 15 * 60;

/**
 * Runs of Smissmas Sleigh Run that were flown while a play counted at most 120
 * points for its campaign count in full (#2046,
 * services/sleigh/campaign-repair.ts). At the deploy and every hour until
 * nothing is left to raise, a single marker read after that.
 */
const sleighCampaignJob = defineJob({
	name: "sleigh-campaign-repair",
	async run(ctx) {
		const report = await repairSleighCampaignOnce({
			last: process.uptime() > DEPLOY_SECONDS,
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (report && report.players > 0) {
			ctx.log("sleigh campaign steps raised", { ...report });
		}
		return report;
	},
	runOnStart: true,
	schedule: "21 * * * *",
});

/**
 * What players did on the missions of the Tour of Destruction while its steps
 * did not count (#727, services/challenges/tour-repair.ts). At the deploy and
 * every hour until nothing is left to raise, a single marker read after that.
 */
const tourStepsJob = defineJob({
	name: "tour-steps-repair",
	async run(ctx) {
		const report = await repairTourStepsOnce({
			last: process.uptime() > DEPLOY_SECONDS,
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (report && report.players > 0) {
			ctx.log("tour steps raised", { ...report });
		}
		return report;
	},
	runOnStart: true,
	schedule: "26 * * * *",
});

/**
 * Points of map tasks that got lost after a map change, as far as the saved
 * waves prove them (#3721, services/challenges/map-change-repair.ts). Once, at
 * the deploy; the hourly schedule is the backstop, a single marker read.
 */
const mapChangeJob = defineJob({
	name: "map-change-repair",
	async run(ctx) {
		const report = await repairMapChangeOnce({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (report) {
			ctx.log("map change points given back", { ...report });
		}
		return report;
	},
	runOnStart: true,
	schedule: "31 * * * *",
});

export const challengesJobs: Job[] = [
	communityChallengeRefresh,
	communityChallengeComplete,
	communityChallengePayout,
	communityChallengePool,
	ensureSeasonPackJob,
	ensureMvmPacksJob,
	ensureTitlePacksJob,
	ensureAotPacksJob,
	ensureCampaignPicturesJob,
	ensureModePacksJob,
	santaHatToPackJob,
	ensureModeModulesJob,
	unlockPastPacksJob,
	christmasWonderlandJob,
	priceBattlePassJob,
	autoSidePanelsJob,
	sleighCampaignJob,
	tourStepsJob,
	mapChangeJob,
	bonusRecheckJob,
	autoStartJob,
];
