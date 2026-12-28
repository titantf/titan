// The clock of a job (#1758). The game server tells how many seconds were
// worked in all and whether the clock runs; the site keeps the number, never
// more than the time since the job was accepted, and shares the gems when the
// time is full. The number only grows, so a report that comes twice, late or
// after a restart never counts a minute twice.
import {
	HIRE_LIMITS,
	type HireWait,
	hireWaitSeconds,
} from "@hype/contracts/hire-rules";
import { HireJobModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { hireError, jobNotFound } from "./errors";
import { settleJob } from "./settle";
import {
	type HireCtx,
	type Id,
	type JobRow,
	type Session,
	secondsAfter,
} from "./types";

export interface Tick {
	/** Why the clock stands still, or null while it runs. */
	stopped: HireWait | null;
	/** Seconds worked in all, as the game server counted. */
	worked: number;
}

/** Seconds that can be true: never less than known, never more than passed. */
function believable(job: JobRow, worked: number, now: Date): number {
	const passed = job.acceptedAt
		? Math.floor((now.getTime() - job.acceptedAt.getTime()) / 1000)
		: 0;
	return Math.max(
		job.workedSeconds,
		Math.min(worked, passed, job.minutes * 60)
	);
}

/**
 * Until when a stopped job waits. Only a map change makes a wait longer. More
 * worked seconds than before mean the clock ran since the last report (the one
 * that said so was lost), so this is a new wait.
 */
function waitUntil(
	job: JobRow,
	why: HireWait,
	worked: number,
	now: Date
): Date {
	const fresh = secondsAfter(now, hireWaitSeconds(why));
	const ranSince = worked > job.workedSeconds;
	if (job.status !== "waiting" || !job.waitUntil || ranSince) {
		return fresh;
	}
	return why === "map" && fresh > job.waitUntil ? fresh : job.waitUntil;
}

const readJob = (jobId: Id | string, session: Session) =>
	HireJobModel.findById(jobId).session(session).lean<JobRow | null>();

async function saveTick(
	job: JobRow,
	tick: Tick,
	now: Date,
	session: Session
): Promise<JobRow | null> {
	const worked = believable(job, tick.worked, now);
	return await HireJobModel.findOneAndUpdate(
		{ _id: job._id, open: true },
		{
			$set: {
				dueSeenAt: null,
				lastWorkAt: now,
				status: tick.stopped ? "waiting" : "running",
				waitUntil: tick.stopped
					? waitUntil(job, tick.stopped, worked, now)
					: null,
				waitWhy: tick.stopped,
				workedSeconds: worked,
			},
		},
		{ returnDocument: "after", session }
	).lean<JobRow | null>();
}

/** One report of the game server. A job that already ended stays as it is. */
export async function tickJob(
	jobId: Id | string,
	serverId: Id | string,
	tick: Tick,
	ctx: HireCtx
): Promise<JobRow> {
	return await withTransaction(
		async (session) => {
			const job = await readJob(jobId, session);
			if (!job?.serverId.equals(serverId)) {
				throw jobNotFound();
			}
			const saved = job.open
				? await saveTick(job, tick, ctx.now, session)
				: null;
			if (!saved) {
				return job;
			}
			if (saved.workedSeconds < saved.minutes * 60) {
				return saved;
			}
			return (
				(await settleJob(saved._id, { why: "full" }, { ...ctx, session })) ??
				saved
			);
		},
		{ session: ctx.session }
	);
}

/** Take a question back, or end a job: worked minutes paid, the rest refunded. */
async function finish(
	job: JobRow,
	end: { by: Id | string; why: "hirer" | "staff" | "target" },
	ctx: HireCtx,
	session: Session
): Promise<JobRow> {
	if (job.status === "asked") {
		const gone = await HireJobModel.findOneAndUpdate(
			{ _id: job._id, status: "asked" },
			{ $set: { endedAt: ctx.now, status: "expired" } },
			{ returnDocument: "after", session }
		).lean<JobRow | null>();
		if (gone) {
			return gone;
		}
	}
	const done = await settleJob(job._id, end, { ...ctx, session });
	if (!done) {
		throw hireError("wrongState", "This job has already ended.");
	}
	return done;
}

/**
 * One of the two ends it. `worked` is the game server's count when the end
 * comes from there, so the last minute is not lost.
 */
export async function endJob(
	userId: Id | string,
	jobId: Id | string,
	ctx: HireCtx & { worked?: number }
): Promise<JobRow> {
	return await withTransaction(
		async (session) => {
			const job = await readJob(jobId, session);
			const isHirer = job?.hirerId.equals(userId);
			if (!(job && (isHirer || job.targetId.equals(userId)))) {
				throw jobNotFound();
			}
			if (job.open && ctx.worked !== undefined) {
				await HireJobModel.updateOne(
					{ _id: job._id, open: true },
					{ $set: { workedSeconds: believable(job, ctx.worked, ctx.now) } },
					{ session }
				);
			}
			return await finish(
				job,
				{ by: userId, why: isHirer ? "hirer" : "target" },
				ctx,
				session
			);
		},
		{ session: ctx.session }
	);
}

/** Staff end a job with the same fair split, logged with the reason. */
export async function staffEndJob(
	actor: StaffActor,
	jobId: string,
	reason: string,
	now = new Date()
): Promise<JobRow> {
	return await withTransaction(async (session) => {
		const job = await readJob(jobId, session);
		if (!job) {
			throw jobNotFound();
		}
		const done = await finish(
			job,
			{ by: actor.id, why: "staff" },
			{ now },
			session
		);
		await logStaffAction(
			actor,
			`ended the hire job ${jobId} (target paid ${done.paidGems} gems, ${done.refundedGems} gems back to the hirer): ${reason}`,
			{ session }
		);
		return done;
	});
}

/** A paused job is over once its time has been out for a whole sweep. */
export const DUE_GRACE_MS = 60_000;

/**
 * Every minute: close questions nobody answered, pause jobs the game server
 * went silent about (a crash is nobody's fault) and end those nobody came
 * back to. The end waits for one more sweep, so a game server that could not
 * reach the site for a while gets its reports in first. A job that fails does
 * not stop the others; the call throws at the end, and the next run tries it.
 */
export async function sweepHireJobs(now: Date, signal?: AbortSignal) {
	const expired = await HireJobModel.updateMany(
		{ answerBy: { $lte: now }, status: "asked" },
		{ $set: { endedAt: now, status: "expired" } }
	);
	const silent = await HireJobModel.updateMany(
		{
			lastWorkAt: { $lte: secondsAfter(now, -HIRE_LIMITS.silentSeconds) },
			open: true,
			status: "running",
		},
		{
			$set: {
				status: "waiting",
				waitUntil: secondsAfter(now, HIRE_LIMITS.mapSeconds),
				waitWhy: "map",
			},
		}
	);
	const due = await HireJobModel.find(
		{
			dueSeenAt: { $lte: new Date(now.getTime() - DUE_GRACE_MS + 5000) },
			open: true,
			status: "waiting",
			waitUntil: { $lte: now },
		},
		{ _id: 1 }
	)
		.sort({ waitUntil: 1 })
		.limit(200)
		.lean<{ _id: Id }[]>();
	const failures = new Failures();
	let ended = 0;
	for (const { _id } of due) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per job, few jobs
		const done = await failures.run(
			{ action: "hire.end_failed", jobId: String(_id) },
			() => endIfStillDue(_id, now)
		);
		ended += done ? 1 : 0;
	}
	await HireJobModel.updateMany(
		{
			dueSeenAt: null,
			open: true,
			status: "waiting",
			waitUntil: { $lte: now },
		},
		{ $set: { dueSeenAt: now } }
	);
	failures.throwIfAny("hire jobs could not be ended");
	return {
		ended,
		expired: expired.modifiedCount,
		paused: silent.modifiedCount,
	};
}

/** The clock may have started again since the sweep read the job. */
async function endIfStillDue(jobId: Id, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const still = await HireJobModel.exists({
			_id: jobId,
			dueSeenAt: { $ne: null },
			open: true,
			status: "waiting",
			waitUntil: { $lte: now },
		}).session(session);
		return still
			? (await settleJob(jobId, { why: "waited" }, { now, session })) !== null
			: false;
	});
}
