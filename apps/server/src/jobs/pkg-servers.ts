// Work package: servers. Extra scheduled jobs owned by this package (append here).
// (save_server_stat.php is implemented by the stats package: `save-server-stat`.)
import { MAP_WEEK_CHECK_MINUTES } from "@hype/contracts/staff-map-week";

import { ensureMonthRates } from "../services/commerce/raised";
import { settleServerBoostLevels } from "../services/servers/boosts/levels";
import { syncServerCommands } from "../services/servers/command-sync";
import { syncServerCosts } from "../services/servers/cost-sync";
import { fillMissingCountries } from "../services/servers/geo-country";
import { broadcastSeeds } from "../services/servers/jobs";
import { moveToKualaLumpurOnce } from "../services/servers/kuala-lumpur-move";
import { pollServers } from "../services/servers/live-state/poller";
import { runMapAdds } from "../services/servers/map-adds/run";
import { runMapWeek } from "../services/servers/map-week/run";
import { tellNews } from "../services/servers/news-chat";
import { checkSponsoredMaps } from "../services/servers/sponsored/map-check";
import { syncPublishedBuild } from "../services/servers/stable-build";
import { runTestServerSetups } from "../services/servers/test-servers/setup";
import { postUpdates } from "../services/updates/discord";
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
 * The MvM and Idle servers moved to Kuala Lumpur (titantf/titan#1190): their
 * rows get Malaysia's code and flag at the first deploy, a single marker read
 * after that (services/servers/kuala-lumpur-move.ts).
 */
const kualaLumpurMove = defineJob({
	name: "server-kuala-lumpur-move",
	async run(ctx) {
		const servers = await moveToKualaLumpurOnce(new Date());
		if (servers) {
			ctx.log("moved servers say Malaysia", { servers });
		}
		return servers;
	},
	runOnStart: true,
	schedule: "41 * * * *",
});

/**
 * What the game servers cost a month, priced daily from the public Azure
 * Retail Prices API for each machine's VM size, disk and region, for the Play
 * page card and the Titan+ goal (titantf/titan#954). A deploy uses the day's
 * prices again: Azure refuses a caller that asks too often (#3820).
 */
const serverCostSync = defineJob({
	name: "server-cost-sync",
	run: (ctx) => syncServerCosts({ reuse: ctx.trigger === "start" }),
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
	resume: true,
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

/**
 * Maps staff add from the portal (titantf/titan#1489). A change stream starts
 * it (./stream/triggers.ts); the schedule goes on with servers that were slow
 * to answer and with a storage setting that came later. A big map takes a
 * while to download, pack and send. The same run checks the files of the maps
 * sponsors handed in (titantf/titan#672): one big file in memory at a time.
 */
export const mapAdds = defineJob({
	name: "map-adds",
	async run(ctx) {
		await checkSponsoredMaps(ctx);
		await runMapAdds(ctx);
	},
	schedule: "*/2 * * * *",
	timeoutMs: 45 * 60_000,
});

/**
 * Tells an update in the chat of every game server when it starts to show
 * there (titantf/titan#188), and posts it on Discord when its date comes
 * (#1962). The delayed job queue runs it at each of those times
 * (jobs/stream/arm-rules.ts); the schedule is the backstop. Each update is
 * claimed once per place, so overlapping runs never tell it twice.
 */
export const newsGameChat = defineJob({
	name: "news-game-chat",
	async run(ctx) {
		const told = await tellNews();
		if (told.news > 0) {
			ctx.log("told updates in the game chat", { ...told });
		}
		const discord = await postUpdates();
		if (discord > 0) {
			ctx.log("posted updates on Discord", { discord });
		}
		return { ...told, discord };
	},
	schedule: "*/5 * * * *",
	timeoutMs: 60_000,
});

/**
 * The map of the week (titantf/titan#377): gives a new week its map, puts it
 * in the map pools while staff have that switched on, and takes the old one
 * out. Servers read their pool as after any edit, from the next map on.
 */
const mapWeek = defineJob({
	name: "map-week",
	async run(ctx) {
		const result = await runMapWeek();
		if (result.added + result.stuck > 0) {
			ctx.log("map of the week in the map pools", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: `*/${MAP_WEEK_CHECK_MINUTES} * * * *`,
	timeoutMs: 2 * 60_000,
});

/**
 * Sets up the test servers staff made or reset (titantf/titan#667): waits for
 * TF2, installs SourceMod and the Titan plugins, reads the plugin list back.
 * It may stop at any step: the next run starts that step again. Without such a
 * server it only asks the database.
 */
const testServerSetup = defineJob({
	name: "test-server-setup",
	run: runTestServerSetups,
	schedule: "* * * * *",
	timeoutMs: 15 * 60_000,
});

/**
 * A server whose boosts fell asleep or woke with Titan+ changes its level with
 * no boost placed (titantf/titan#6311): its boosters hear of a higher one here.
 */
const serverBoostLevels = defineJob({
	name: "server-boost-levels",
	async run(ctx) {
		const changes = await settleServerBoostLevels();
		if (changes.length > 0) {
			ctx.log("server boost levels changed", { changes });
		}
		return { changed: changes.length };
	},
	runOnStart: true,
	schedule: "* * * * *",
	timeoutMs: 60_000,
});

export const serversJobs: Job[] = [
	sendSeeds,
	serverStatusPoll,
	serverCountryFill,
	kualaLumpurMove,
	serverCostSync,
	fxRates,
	publishedBuildSync,
	serverCommandSync,
	mapAdds,
	newsGameChat,
	mapWeek,
	testServerSetup,
	serverBoostLevels,
];
