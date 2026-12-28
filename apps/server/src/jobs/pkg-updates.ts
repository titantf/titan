// Work package: updates (the /updates hub). Scheduled jobs of this package.
import { ENV } from "../env.server";
import { syncGithubReleases } from "../services/updates/github-releases";
import { writeHistoryOnce } from "../services/updates/history";
import { syncHypeRecords } from "../services/updates/hype-sync";
import { politeSteamFetch } from "../services/updates/steam-client";
import { importSteamAnnouncements } from "../services/updates/steam-import";
import { defineJob, type Job } from "./types";

/** Whether the Steam importer may run (UPDATES_STEAM_IMPORT, off by default). */
export const steamImportEnabled = (): boolean =>
	ENV.UPDATES_STEAM_IMPORT === true;

/** Whether the legacy import may run (UPDATES_LEGACY_IMPORT, off: Security holds it). */
export const legacyImportEnabled = (): boolean =>
	ENV.UPDATES_LEGACY_IMPORT === true;

/**
 * New and edited Steam group announcements, hourly: the whole group is read
 * (4 requests for the 388 posts of 2016 to 2022, 1 a second) and only changed
 * posts are written. A post that cannot be imported alerts staff once.
 */
export const updatesSteamJob = defineJob({
	name: "updates-steam",
	async run(ctx) {
		if (!steamImportEnabled()) {
			ctx.log("UPDATES_STEAM_IMPORT is off, skipping");
			return { skipped: true };
		}
		const result = await importSteamAnnouncements({
			fetch: politeSteamFetch,
			signal: ctx.signal,
		});
		if (result.notImported.length > 0) {
			await ctx.alert(
				"updates-steam-not-imported",
				`Steam posts not imported: ${result.notImported.map((n) => `${n.id} (${n.reason})`).join(", ")}`
			);
		}
		const { notImported, ...counts } = result;
		ctx.log("imported", { ...counts, notImported: notImported.length });
		return { ...counts, notImported: notImported.length };
	},
	schedule: "17 * * * *", // hourly at :17 UTC
	timeoutMs: 20 * 60_000,
});

/**
 * Update rows of hype's own blog posts, events and seasonal pages. Runs a few
 * seconds after one of those records changes (job stream trigger,
 * jobs/stream/triggers.ts); the schedule is the backstop.
 */
export const updatesHypeSyncJob = defineJob({
	name: "updates-hype-sync",
	async run(ctx) {
		const result = await syncHypeRecords(ctx.startedAt);
		ctx.log("synced", { ...result });
		return result;
	},
	schedule: "*/15 * * * *",
});

/**
 * The GitHub releases of the day as one update in plain words (#1962), written
 * by an AI (#1999). A read or an answer that fails changes nothing; the next run
 * tries again. The first run writes every day since 15 December, a few at once.
 */
export const updatesGithubJob = defineJob({
	name: "updates-github",
	async run(ctx) {
		const result = await syncGithubReleases({ signal: ctx.signal });
		ctx.log("reason" in result ? "not read" : "synced", { ...result });
		return result;
	},
	schedule: "23 * * * *", // hourly at :23 UTC
	timeoutMs: 30 * 60_000,
});

/**
 * The updates since the first day of Titan 3, once (#4588). A run that cannot
 * read a picture writes nothing, and the next one tries again.
 */
export const updatesHistoryJob = defineJob({
	name: "updates-history",
	async run(ctx) {
		const result = await writeHistoryOnce({ signal: ctx.signal });
		if (!result) {
			return { done: true };
		}
		ctx.log("missing" in result ? "days not there" : "written", { ...result });
		return "missing" in result
			? { missing: result.missing.length }
			: { ...result };
	},
	schedule: "*/20 * * * *",
	timeoutMs: 15 * 60_000,
});

export const updatesJobs: Job[] = [
	updatesSteamJob,
	updatesHypeSyncJob,
	updatesGithubJob,
	updatesHistoryJob,
];
