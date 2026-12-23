// The mission pools of the game servers (titantf/titan#1488).
import { importMissionPoolOnce } from "../services/servers/mission-pools/import";
import { defineJob, type Job } from "./types";

/**
 * Makes the first mission pool for all servers at the first deploy
 * (services/servers/mission-pools/import.ts), a single marker read after that.
 */
const importMissionPoolJob = defineJob({
	name: "mission-pool-import",
	async run(ctx) {
		const result = await importMissionPoolOnce(ctx.startedAt);
		if (result) {
			ctx.log("mission pool for all servers made", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "23 * * * *",
});

export const missionPoolJobs: readonly Job[] = [importMissionPoolJob];
