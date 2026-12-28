// The mission pools of the game servers (titantf/titan#1488), the goal
// contracts of Slender Fortress (titantf/titan#1732) and the daily contracts
// for Titan+ members (titantf/titan#370).
import {
	fillPlusRulesOnce,
	fixPlusBossOnce,
	seedPlusDailiesOnce,
} from "../services/game/quests-law/plus-dailies";
import { seedSlenderGoalsOnce } from "../services/game/quests-law/slender-goals";
import { importMissionPoolOnce } from "../services/servers/mission-pools/import";
import { addShippedMissions } from "../services/servers/mission-pools/shipped";
import { defineJob, type Job } from "./types";

/**
 * Makes the first mission pool for all servers at the first deploy
 * (services/servers/mission-pools/import.ts), then puts missions that came
 * into the repository later in it (./shipped.ts there); two marker reads when
 * there is nothing new.
 */
const importMissionPoolJob = defineJob({
	name: "mission-pool-import",
	async run(ctx) {
		const result = await importMissionPoolOnce(ctx.startedAt);
		if (result) {
			ctx.log("mission pool for all servers made", { ...result });
		}
		const shipped = await addShippedMissions(ctx.startedAt);
		if (shipped) {
			ctx.log("new missions are on for all servers", { ...shipped });
		}
		return result ?? shipped;
	},
	runOnStart: true,
	schedule: "23 * * * *",
});

/** Adds the Slender goal contracts at the first deploy (slender-goals.ts). */
const slenderGoalsJob = defineJob({
	name: "slender-goals",
	async run(ctx) {
		const result = await seedSlenderGoalsOnce();
		if (result) {
			ctx.log("Slender goal contracts added", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "29 * * * *",
});

/** Adds the Titan+ daily contracts at the first deploy (plus-dailies.ts). */
const plusDailiesJob = defineJob({
	name: "plus-dailies",
	async run(ctx) {
		const result = await seedPlusDailiesOnce();
		if (result) {
			ctx.log("Titan+ daily contracts added", { ...result });
		}
		const rules = await fillPlusRulesOnce();
		if (rules) {
			ctx.log("Titan+ daily contracts got their rules", { ...rules });
		}
		const boss = await fixPlusBossOnce();
		if (boss) {
			ctx.log("Titan+ boss damage contract corrected", { ...boss });
		}
		return result ?? rules ?? boss;
	},
	runOnStart: true,
	schedule: "31 * * * *",
});

export const missionPoolJobs: readonly Job[] = [
	importMissionPoolJob,
	slenderGoalsJob,
	plusDailiesJob,
];
