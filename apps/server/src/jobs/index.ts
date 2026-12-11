// Scheduler entry: cron schedules (croner, UTC), the live job layer (delayed
// job queue + job change stream, ./live.ts), graceful shutdown and the
// /api/jobs routes. Every run goes through `runJob` (./runner.ts: the Mongo
// lock, so only one instance runs a given job at a time). Jobs are listed in
// ./registry.ts; packages edit only their own job file.
import { hasRole } from "@hype/auth";
import { Cron } from "croner";
import { log } from "evlog";
import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";

import { ENV } from "../env.server";
import type { AppEnv } from "../lib/http";
import { HttpError, notFound, safeEqual, unauthorized } from "../lib/http";
import { tagRoute } from "../lib/route-meta";
import { markStaffAudited, staffAuditTrail } from "../lib/staff-audit";
import type { LiveJobs } from "./live";
import { startLiveJobs } from "./live";
import { findJob, jobs } from "./registry";
import { drainRuns, runJob } from "./runner";
import { jobStatuses } from "./status";

export { findJob, jobs } from "./registry";
export {
	INSTANCE_ID,
	type JobRunResult,
	runJob,
	summarizeResult,
} from "./runner";
export {
	type JobStatus,
	jobStatuses,
	OVERDUE_FACTOR,
	OVERDUE_MIN_MS,
	overdueJobs,
	scheduleIntervalMs,
} from "./status";

/**
 * The schedule slot a cron tick belongs to: the latest scheduled time at or
 * before now (croner fires at or after it; it compares whole seconds).
 */
export const scheduleSlot = (cron: Cron, now = new Date()): Date | undefined =>
	cron.previousRuns(1, new Date(now.getTime() + 1000))[0];

let crons: Cron[] = [];
let live: Promise<LiveJobs | null> | null = null;

/** Start the cron schedules (UTC), the only way the jobs run in tests. */
function startCrons() {
	crons = jobs.map(
		(job) =>
			new Cron(
				job.schedule,
				{ name: job.name, protect: true, timezone: "UTC" },
				async (self: Cron) => {
					await runJob(job, "cron", { slot: scheduleSlot(self) });
				}
			)
	);
}

/**
 * Start the scheduler: the backstop cron schedules, the delayed job
 * dispatcher and the job change stream (`live: false` skips the last two).
 * Returns a stop function.
 */
export function startScheduler({ live: withLive = true } = {}): () => void {
	stopScheduler();
	startCrons();
	if (withLive) {
		live = startLiveJobs().catch((error: unknown) => {
			log.error({
				action: "job.live.start_failed",
				error: error instanceof Error ? error.message : String(error),
			});
			return null;
		});
	}
	return stopScheduler;
}

/** Stop the cron schedules (the live layer stops in `stopJobs`). */
export function stopScheduler(): void {
	for (const cron of crons) {
		cron.stop();
	}
	crons = [];
}

/**
 * Graceful shutdown: stop the schedules and the job stream, abort running
 * jobs (`ctx.signal`), wait up to `graceMs` for them, then release every lock
 * this instance still holds (`lastStatus: "interrupted"`) so other replicas
 * can run those jobs right away instead of after `lockedUntil`. Delayed rows
 * of interrupted runs are handed back; a run that never ends keeps its rows
 * until their claim lease runs out, then the next scheduler claims them.
 */
export async function stopJobs({ graceMs = 15_000 } = {}): Promise<void> {
	stopScheduler();
	const pending = live;
	live = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const closeLive = (async () => {
		const handle = await pending;
		await Promise.race([
			handle?.close(),
			new Promise<void>((resolve) => {
				timer = setTimeout(resolve, graceMs);
			}),
		]);
	})();
	await Promise.all([drainRuns({ graceMs }), closeLive]);
	clearTimeout(timer);
}

/** /api/jobs: status and manual triggers (Bearer JOBS_SECRET or admin session). */
export const jobsRoutes = new Hono<AppEnv>()
	.use(
		markStaffAudited(
			tagRoute<MiddlewareHandler<AppEnv>>(
				(c, next) => {
					const header = c.req.header("authorization") ?? "";
					const token = header.startsWith("Bearer ") ? header.slice(7) : "";
					if (token) {
						if (!(ENV.JOBS_SECRET && safeEqual(token, ENV.JOBS_SECRET))) {
							throw unauthorized("Invalid job token");
						}
						return next();
					}
					const user = c.get("user");
					if (!user) {
						throw unauthorized();
					}
					if (!hasRole(user.role, "admin")) {
						throw new HttpError(403, "FORBIDDEN", "Admin only");
					}
					// A staff member's manual run goes to the staff log.
					return staffAuditTrail(c, next);
				},
				{ kind: "auth", role: "admin", schemes: ["bearer", "session"] }
			)
		)
	)
	.get("/", async (c) => c.json({ jobs: await jobStatuses() }))
	.post("/:name/run", async (c) => {
		const job = findJob(c.req.param("name"));
		if (!job) {
			throw notFound("Unknown job");
		}
		const result = await runJob(job, "manual");
		return c.json(result, result.ran ? 200 : 409);
	});
