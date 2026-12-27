// Scheduler entry: cron schedules (croner, UTC), the live job layer (delayed
// job queue + job change stream, ./live.ts), graceful shutdown and the
// /api/jobs routes. Every run goes through `runJob` (./runner.ts: the Mongo
// lock, so only one instance runs a given job at a time). Jobs are listed in
// ./registry.ts; packages edit only their own job file.
import { hasRole } from "@hype/auth";
import { Cron } from "croner";
import { log } from "evlog";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import {
	type AppEnv,
	HttpError,
	notFound,
	safeEqual,
	unauthorized,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe, tagRoute } from "../lib/route-meta";
import { markStaffAudited, staffAuditTrail } from "../lib/staff-audit";
import { closedGateError, confirmCritical } from "../lib/staff-gate";
import { catchUpMissed, scheduleSlot } from "./catch-up";
import { type LiveJobs, startLiveJobs } from "./live";
import { requeueDead } from "./queue/store";
import { findJob, jobs } from "./registry";
import { drainRuns, resumeRuns, runJob } from "./runner";
import { slotOfTick, spreadSchedule } from "./spread";
import { jobStatuses } from "./status";

export { scheduleSlot } from "./catch-up";
export { scheduleIntervalMs } from "./interval";
export { findJob, jobs } from "./registry";
export {
	INSTANCE_ID,
	type JobRunResult,
	resumeRuns,
	runJob,
	summarizeResult,
} from "./runner";
export {
	type JobStatus,
	jobStatuses,
	OVERDUE_FACTOR,
	OVERDUE_MIN_MS,
	overdueJobs,
} from "./status";

/** Every minute, half a minute away from the jobs that start on the minute. */
const RESUME_SCHEDULE = "30 * * * * *";

let crons: Cron[] = [];
let live: Promise<LiveJobs | null> | null = null;

/** Make up the scheduled runs a restart, a cut-off or a failure left out. */
async function runMissedJobs() {
	try {
		await catchUpMissed();
	} catch (error) {
		log.error({
			action: "job.catch_up_failed",
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

/**
 * Start the cron schedules (UTC), the only way the jobs run in tests. Each job
 * starts at its own second of the minute (./spread.ts).
 */
function startCrons() {
	crons = jobs.map(
		(job) =>
			new Cron(
				spreadSchedule(job),
				{ name: job.name, protect: true, timezone: "UTC" },
				async (self: Cron) => {
					await runJob(job, "cron", {
						slot: slotOfTick(job, scheduleSlot(self)),
					});
				}
			)
	);
	// Not only at the start: the lock of a killed run still holds then.
	crons.push(
		new Cron(
			"*/5 * * * *",
			{ name: "jobs-catch-up", protect: true, timezone: "UTC" },
			runMissedJobs
		)
	);
	// Every instance keeps looking: a deploy may cut a run off in an instance
	// that stops after this one started. Not `protect`: a long resumed run
	// must not hold up the others.
	crons.push(
		new Cron(RESUME_SCHEDULE, { timezone: "UTC" }, async () => {
			try {
				await resumeRuns(jobs);
			} catch (error) {
				log.error({
					action: "job.resume_failed",
					error: error instanceof Error ? error.message : String(error),
				});
			}
		})
	);
}

/** Jobs marked `runOnStart` run once now (each deploy), under their lock. */
function runStartJobs() {
	for (const job of jobs) {
		if (job.runOnStart) {
			runJob(job, "start").catch((error: unknown) => {
				log.error({
					action: "job.start_failed",
					error: error instanceof Error ? error.message : String(error),
					job: job.name,
				});
			});
		}
	}
}

/**
 * Start the scheduler: the backstop cron schedules (and once, the
 * `runOnStart` jobs and the runs that were missed, ./catch-up.ts), the
 * delayed job dispatcher and the job change stream (`live: false` skips the
 * last two). Returns a stop function.
 */
export function startScheduler({ live: withLive = true } = {}): () => void {
	stopScheduler();
	startCrons();
	runStartJobs();
	runMissedJobs();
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
				async (c, next) => {
					const header = c.req.header("authorization") ?? "";
					const token = header.startsWith("Bearer ") ? header.slice(7) : "";
					if (token) {
						if (!(ENV.JOBS_SECRET && safeEqual(token, ENV.JOBS_SECRET))) {
							throw unauthorized("Invalid job token");
						}
						await next();
						return;
					}
					const user = c.get("user");
					if (!user) {
						throw unauthorized();
					}
					if (!hasRole(user.role, "admin")) {
						throw (
							closedGateError(c.get("staffGate") ?? null, "admin") ??
							new HttpError(403, "FORBIDDEN", "Admin only")
						);
					}
					await confirmCritical(c);
					// A staff member's manual run goes to the staff log.
					await staffAuditTrail(c, next);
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
	})
	// Dead letters of a job back in the queue, due now. A retried click with the
	// same Idempotency-Key replays the first answer; a new call finds none left.
	.post(
		"/:name/dead/requeue",
		describe({
			description:
				"Moves every dead-lettered delayed run of the job (failed too many times) back into the queue, due now.",
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: z.object({ requeued: z.number().int() }),
			summary: "Requeue a job's dead letters",
			tags: ["jobs"],
		}),
		idempotent(),
		async (c) => {
			const job = findJob(c.req.param("name"));
			if (!job) {
				throw notFound("Unknown job");
			}
			const requeued = await requeueDead(job.name);
			log.info({ action: "job.queue.requeue_dead", job: job.name, requeued });
			return c.json({ requeued });
		}
	);
