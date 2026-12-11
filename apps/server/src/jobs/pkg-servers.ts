// Work package: servers. Extra scheduled jobs owned by this package (append here).
// (save_server_stat.php is implemented by the stats package: `save-server-stat`.)
import { broadcastSeeds } from "../services/servers/jobs";
import { pollServers } from "../services/servers/live-state/poller";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Legacy send_seed.php: announce pending "looking for players" requests on
 * Discord (role ping). Each request is claimed atomically before posting, so
 * overlapping runs never announce twice. Runs when a request is inserted
 * (job stream trigger, jobs/stream/triggers.ts); the schedule is the backstop.
 */
export const sendSeeds = defineJob({
	name: "send-seeds",
	run: () => broadcastSeeds(),
	schedule: "*/10 * * * *",
	timeoutMs: 2 * 60_000,
});

/**
 * Live server status: A2S_INFO (+ A2S_PLAYER when the plugin has not listed
 * the players recently) of every enabled server, in parallel, every 15 s.
 * The job lock keeps it to one API process; a run takes ~1 to 4 s.
 */
const serverStatusPoll = defineJob({
	name: "server-status-poll",
	async run(ctx) {
		const result = await pollServers({ signal: ctx.signal });
		if (result.failed > 0) {
			ctx.log("live state writes failed", { failed: result.failed });
		}
		return result;
	},
	schedule: "*/15 * * * * *",
	timeoutMs: 30_000,
});

export const serversJobs: Job[] = [sendSeeds, serverStatusPoll];
