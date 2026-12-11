// Work package: workshop — extra scheduled jobs owned by this package (append here).
import { recountWorkshopSocial } from "../services/workshop/social-recount";
import { sweepUploads } from "../services/workshop/uploads";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Rebuilds workshop vote counters, the "Top" / "Best" sort keys, favourite
 * counts and collection scores from their source rows. Run once after the
 * deploy that adds votes and collections and after the legacy import
 * (POST /api/jobs/workshop-recount/run), then nightly to fix drift.
 * Pure recomputation → idempotent.
 */
const workshopRecount = defineJob({
	name: "workshop-recount",
	async run(ctx) {
		return await recountWorkshopSocial(ctx.signal);
	},
	schedule: "37 4 * * *", // daily 04:37 UTC
	timeoutMs: 30 * 60_000,
});

/**
 * Deletes Item Designer sounds nobody attached to a submission within 24
 * hours (bytes and record), and finishes removals a crash interrupted.
 * Deleting what is already gone is a no-op → idempotent.
 */
const workshopUploadSweep = defineJob({
	name: "workshop-upload-sweep",
	async run() {
		return await sweepUploads();
	},
	schedule: "17 * * * *", // hourly at :17 UTC
});

export const workshopJobs: Job[] = [workshopRecount, workshopUploadSweep];
