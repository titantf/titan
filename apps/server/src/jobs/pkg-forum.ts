// Work package: forum — extra scheduled jobs owned by this package (append here).
import { reindexForum } from "../services/forum/maintenance";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Rebuilds forum caches (view/comment/reaction/like counters, last activity,
 * thread tag ids, poll back-refs) from the source collections. Run once after
 * the legacy import (POST /api/jobs/forum-reindex/run) and nightly to fix drift.
 * Pure recomputation → idempotent.
 */
const forumReindex = defineJob({
	name: "forum-reindex",
	async run(ctx) {
		return await reindexForum((message) => ctx.log(message));
	},
	schedule: "17 4 * * *", // daily 04:17 UTC
	timeoutMs: 30 * 60_000,
});

export const forumJobs: Job[] = [forumReindex];
