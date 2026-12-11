// Work package: retention. Deletes what is past its retention period (device
// list, closed tickets, decided staff applications; chat, joins and leaves
// and notifications are kept as the stats source), closes open tickets with no reply for 12 months, and clears
// the imported profiles.lastIp, in the mode RETENTION_MODE sets: off by
// default, "count" to only count, "delete" to delete and close
// (services/retention).
import { ENV } from "../env.server";
import { runRetention } from "../services/retention/sweep";
import { parseRetentionMode } from "../services/retention/switch";
import type { Job } from "./types";
import { defineJob } from "./types";

export const retentionSweep = defineJob({
	name: "retention-sweep",
	run: (ctx) =>
		runRetention({
			log: ctx.log,
			mode: parseRetentionMode(ENV.RETENTION_MODE),
			signal: ctx.signal,
		}),
	schedule: "41 3 * * *",
	// Eight rules at up to 100 batches each, with a pause between batches.
	timeoutMs: 60 * 60_000,
});

export const retentionJobs: Job[] = [retentionSweep];
