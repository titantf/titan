// What a player sees of their own bulk jobs (/api/bulk-jobs). A job of
// somebody else does not exist here.
import type {
	BulkDrop,
	BulkJob,
	BulkJobList,
	BulkJobView,
} from "@hype/contracts/bulk-jobs";
import { DomainError } from "@hype/contracts/errors";
import type { PageResult } from "@hype/contracts/pagination";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { type BulkJobDropDoc, BulkJobDropModel, BulkJobModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { shinyMark } from "../inventory/shiny";
import { ownCopy, paintMark } from "./drops";
import type { BulkJobRow } from "./types";
import { wakeWorker } from "./wake";

/** Results nobody looked at that one answer lists. */
const LIST_MAX = 50;

const jobNotFound = () =>
	new DomainError(404, "BULK_JOB_NOT_FOUND", "This result no longer exists.");

/** The fields `toBulkJob` reads: not the long id lists, nor the detail. */
const JOB_FIELDS = { detail: 0, failedIds: 0, pick: 0 };

type JobFields = Omit<BulkJobRow, "detail" | "failedIds" | "pick">;

export const toBulkJob = (row: JobFields): BulkJob => ({
	auto: Boolean(row.autoAt),
	best: row.best,
	createdAt: row.createdAt.toISOString(),
	done: row.done,
	failed: row.failed.map(({ code, count, message }) => ({
		code,
		count,
		message,
	})),
	finishedAt: row.finishedAt?.toISOString() ?? null,
	id: String(row._id),
	kind: row.kind,
	label: row.label,
	play: row.play,
	reel: row.reel,
	retrying: row.status === "running" && row.tries > 0,
	seen: row.seen,
	status: row.status,
	stopping: row.stopping,
	total: row.total,
});

/** Running jobs and results the player has not seen, newest first. */
export async function listBulkJobs(userId: string): Promise<BulkJobList> {
	// A running job is never marked seen, so one condition finds both.
	const rows = await BulkJobModel.find({ seen: false, userId }, JOB_FIELDS)
		.sort({ _id: -1 })
		.limit(LIST_MAX)
		.lean<JobFields[]>();
	return { jobs: rows.map(toBulkJob) };
}

export async function getBulkJob(
	userId: string,
	id: string
): Promise<BulkJobView> {
	const row = await BulkJobModel.findOne(
		{ _id: id, userId },
		{ failedIds: 0, pick: 0 }
	).lean<JobFields & Pick<BulkJobRow, "detail">>();
	if (!row) {
		throw jobNotFound();
	}
	return { detail: row.detail, job: toBulkJob(row) };
}

const toBulkDrop = (row: BulkJobDropDoc): BulkDrop => ({
	bonus: row.bonus,
	...ownCopy(row),
	count: row.count,
	item: row.item,
	key: row.key,
	level: row.level ?? null,
	...paintMark(row.paint),
	...shinyMark(row.shiny),
	unusual: unusualView(row.unusual),
});

/** What the job gave, best first. */
export async function listBulkDrops(
	userId: string,
	id: string,
	{ limit, page }: { limit: number; page: number }
): Promise<PageResult<BulkDrop>> {
	const own = await BulkJobModel.exists({ _id: id, userId });
	if (!own) {
		throw jobNotFound();
	}
	const filter = { jobId: own._id };
	const [rows, total] = await Promise.all([
		BulkJobDropModel.find(filter)
			.sort({ qualityRank: -1, unusualRank: -1, price: -1, key: 1 })
			.skip((page - 1) * limit)
			.limit(limit)
			.lean<BulkJobDropDoc[]>(),
		BulkJobDropModel.countDocuments(filter),
	]);
	return pageResult(rows.map(toBulkDrop), total, { limit, page });
}

/** Sets a field of the player's job in `status`; any other job stays as it is. */
async function mark(
	userId: string,
	id: string,
	status: Record<string, unknown>,
	set: { seen: true } | { nextAt: Date; stopping: true }
): Promise<BulkJob> {
	const changed = await BulkJobModel.findOneAndUpdate(
		{ ...status, _id: id, userId },
		{ $set: set },
		{ projection: JOB_FIELDS, returnDocument: "after" }
	).lean<JobFields>();
	return changed ? toBulkJob(changed) : (await getBulkJob(userId, id)).job;
}

/**
 * Stop: the group the job is on still finishes. A finished job stays as is.
 * One that waits for its next try ends now, not after the wait.
 */
export async function stopBulkJob(
	userId: string,
	id: string
): Promise<BulkJob> {
	const set = { nextAt: new Date(), stopping: true } as const;
	const job = await mark(userId, id, { status: "running" }, set);
	if (job.status === "running") {
		await wakeWorker();
	}
	return job;
}

/** The player looked at the result. A running job has none yet. */
export const seeBulkJob = (userId: string, id: string): Promise<BulkJob> =>
	mark(userId, id, { status: { $ne: "running" } }, { seen: true });
