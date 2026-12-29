// Game domain: maps. Scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import { defineJob, type Job } from "../../../jobs/types";
import { foldMapPlay } from "../../maps/play-fold";

/**
 * `game-maps-fold` (every 10 min): adds the play that is still waiting to the
 * maps and their days (services/maps/play-fold.ts, #4612). The API does it a
 * few seconds after each event; this is for what a restart left behind.
 */
export const mapsFoldJob = defineJob({
	name: "game-maps-fold",
	async run() {
		return { folded: await foldMapPlay() };
	},
	schedule: "*/10 * * * *",
});

export const mapsGameJobs: Job[] = [mapsFoldJob];
