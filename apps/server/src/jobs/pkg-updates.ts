// Work package: updates (the /updates hub). Scheduled jobs of this package.
import { ENV } from "../env.server";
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
 * Update rows of hype's own blog posts, patch notes, events and seasonal
 * pages. Runs a few seconds after one of those records changes (job stream
 * trigger, jobs/stream/triggers.ts); the schedule is the backstop.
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

export const updatesJobs: Job[] = [updatesSteamJob, updatesHypeSyncJob];
