// Work package: servers. Extra scheduled jobs owned by this package (append here).
// (save_server_stat.php is implemented by the stats package: `save-server-stat`.)
import { ensureMonthRates } from "../services/commerce/raised";
import { syncServerCommands } from "../services/servers/command-sync";
import { syncServerCosts } from "../services/servers/cost-sync";
import { fillMissingCountries } from "../services/servers/geo-country";
import { broadcastSeeds } from "../services/servers/jobs";
import { pollServers } from "../services/servers/live-state/poller";
import { syncPublishedBuild } from "../services/servers/stable-build";
import { defineJob, type Job } from "./types";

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

/**
 * A server added without a country (an Alchemy server, a quick registry
 * entry) gets it from its own address, so the staff lists show the real
 * country with no manual edit (titantf/titan#951). Rows staff already set
 * are never touched.
 */
const serverCountryFill = defineJob({
	name: "server-country-fill",
	run: () => fillMissingCountries(),
	schedule: "17 * * * *",
	timeoutMs: 3 * 60_000,
});

/**
 * What the game servers cost a month, priced daily (and at each deploy) from
 * the public Azure Retail Prices API for each machine's VM size, disk and
 * region, for the Play page card and the Titan+ goal (titantf/titan#954).
 */
const serverCostSync = defineJob({
	name: "server-cost-sync",
	run: () => syncServerCosts(),
	runOnStart: true,
	schedule: "23 3 * * *",
	timeoutMs: 5 * 60_000,
});

/**
 * The day's exchange rates for payments this month in a currency other than
 * US dollars, so the cost card counts them at the rate of their day
 * (titantf/titan#954). Fetches nothing while every payment is in USD.
 */
const fxRates = defineJob({
	name: "fx-rates",
	run: () => ensureMonthRates(),
	schedule: "41 */6 * * *",
	timeoutMs: 60_000,
});

/**
 * The published build (Admin → Servers → Builds, the `version` the game
 * servers compare with) is the plugins-stable release the servers install,
 * read from its manifest on GitHub every 5 minutes and at each API start
 * (titantf/titan#952, #1044). A server that reports a newer build makes the
 * API read it sooner (followReportedBuild, #1072). Nothing else sets it.
 */
const publishedBuildSync = defineJob({
	name: "published-build-sync",
	async run(ctx) {
		const result = await syncPublishedBuild({ signal: ctx.signal });
		if (result.changed) {
			ctx.log("published build follows plugins-stable", { ...result });
		} else if (result.reason) {
			ctx.log("plugins-stable not read, published build kept", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "*/5 * * * *",
	timeoutMs: 60_000,
});

/**
 * The /commands list follows the plugins: each deploy (API start) and once a
 * day, the stored commands are matched to the ones docs-gen read from every
 * RegConsoleCmd and RegAdminCmd (titantf/titan#103). No manual import.
 */
const serverCommandSync = defineJob({
	name: "server-command-sync",
	async run(ctx) {
		const result = await syncServerCommands();
		if (result.added + result.updated + result.removed > 0) {
			ctx.log("commands list synced from the plugins", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "37 4 * * *",
	timeoutMs: 60_000,
});

export const serversJobs: Job[] = [
	sendSeeds,
	serverStatusPoll,
	serverCountryFill,
	serverCostSync,
	fxRates,
	publishedBuildSync,
	serverCommandSync,
];
