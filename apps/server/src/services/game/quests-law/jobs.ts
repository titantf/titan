// Game domain: quests-law — scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import { defineJob, type Job } from "../../../jobs/types";
import { sweepGroupQuests } from "./group-fold";
import { seedGroupQuestsOnce } from "./group-seed";

/**
 * `game-group-quests` (every 10 min): adds points of group contracts that an
 * interrupted fold left behind and pays full ones that are not settled yet
 * (titantf/titan#196). Folds normally run right after each event.
 */
const groupQuests = defineJob({
	name: "game-group-quests",
	partFailed:
		"Some players did not get their reward for a finished group contract. It tries again every 10 minutes.",
	async run(ctx) {
		const result = await sweepGroupQuests();
		if (result.folded > 0 || result.unsettled > 0) {
			ctx.log("group contracts swept", { ...result });
		}
		return result;
	},
	schedule: "*/10 * * * *",
});

/** `group-quests-seed`: the first group contracts, once (#196). */
const groupQuestsSeed = defineJob({
	name: "group-quests-seed",
	async run(ctx) {
		const result = await seedGroupQuestsOnce();
		if (result) {
			ctx.log("group contracts added", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "37 * * * *",
});

export const questsLawGameJobs: Job[] = [groupQuests, groupQuestsSeed];
