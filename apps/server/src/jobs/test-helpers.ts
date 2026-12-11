// Test helpers for the live job layer (queue, job stream, arm rules). Used by
// the jobs tests and by the service suites that prove a money or item job
// still pays exactly once when its queued run and its backstop fire together.
import { DelayedJobModel, JobRunModel } from "@hype/db";

import type { ChangeEvent } from "../lib/change-stream";
import { startDispatcher } from "./queue/dispatcher";
import { runJob } from "./runner";
import { armRules } from "./stream/arm-rules";
import type { ArmRule } from "./stream/arming";
import { armChanged } from "./stream/arming";
import type { Job, JobContext } from "./types";

/** Resolve once `check` holds (polled every 50 ms), or fail after `timeoutMs`. */
export async function until(
	check: () => Promise<boolean> | boolean,
	timeoutMs = 10_000,
	what = "condition"
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	const poll = async (): Promise<void> => {
		if (await check()) {
			return;
		}
		if (Date.now() > deadline) {
			throw new Error(`timed out waiting for ${what}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 50));
		return poll();
	};
	return await poll();
}

/** The arm rule that wakes `job` for records of `collection`. */
export function armRuleFor(job: Job, collection: string): ArmRule {
	const rule = armRules.find(
		(r) => r.collection === collection && r.jobs.includes(job)
	);
	if (!rule) {
		throw new Error(`no arm rule for ${job.name} on ${collection}`);
	}
	return rule;
}

/** Arm records the way the job stream does after their insert. */
export async function armRecords(rule: ArmRule, ids: readonly unknown[]) {
	const changes: ChangeEvent[] = ids.map((id, i) => ({
		_id: { test: i },
		documentKey: { _id: id },
		ns: { coll: rule.collection },
		operationType: "insert",
	}));
	await armChanged(rule, changes);
}

/** Queue rows of a job, oldest due first. */
export const queueRows = (name: string) =>
	DelayedJobModel.find({ name }).sort({ runAt: 1 }).lean();

/** A JobContext for running a job body outside the runner (no lock). */
export function bareContext(job: Job): JobContext {
	return {
		alert: () => Promise.resolve(),
		log: () => undefined,
		name: job.name,
		signal: new AbortController().signal,
		startedAt: new Date(),
		trigger: "manual",
	};
}

/**
 * Fire everything that can run `job` at the same moment: the delayed job
 * dispatcher claims the job's due queue rows and runs it under its JobRun
 * lock, the backstop cron tick runs it under the same lock, and a third run
 * calls the job body with no lock at all (a replica whose lock lease ran
 * out). Resolves once the queue rows of the job are settled; the caller then
 * checks that the money or items moved exactly once.
 */
export async function fireTogether(job: Job): Promise<void> {
	const dispatcher = startDispatcher({ busyRetryMs: 100 });
	try {
		await Promise.all([
			runJob(job, "cron", { slot: new Date() }),
			job.run(bareContext(job)),
		]);
		await until(
			async () =>
				(await DelayedJobModel.countDocuments({ name: job.name })) === 0,
			15_000,
			`the queue rows of ${job.name}`
		);
		await dispatcher.idle();
	} finally {
		await dispatcher.stop();
	}
	await JobRunModel.deleteOne({ name: job.name });
}
