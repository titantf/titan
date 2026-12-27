// Which bulk jobs the toast shows, in what order, and when (#1721). Pure, so
// it is tested without a page.
import {
	BULK_REEL_MAX,
	type BulkJob,
	type BulkKind,
	bulkFailedCount,
} from "@hype/contracts/bulk-jobs";
import type { HubReward } from "@hype/contracts/contracts-hub";

/**
 * A small opening plays its reel on the page that started it. Other tabs wait
 * this long before they offer its result, so they do not spoil the pull.
 */
export const REEL_HOLD_MS = 12_000;

export const isRunning = (job: Pick<BulkJob, "status">): boolean =>
	job.status === "running";

/** How far a job is, 0 to 100: what went through and what did not. */
export function bulkPercent(
	job: Pick<BulkJob, "done" | "failed" | "total">
): number {
	if (job.total <= 0) {
		return 0;
	}
	const handled = job.done + bulkFailedCount(job);
	return Math.min(100, Math.max(0, (handled / job.total) * 100));
}

/**
 * When the toast may show a job. `firstSeen` is when this tab first heard of
 * it: a device whose clock is behind must not wait longer than the hold.
 */
export function shownFrom(
	job: Pick<BulkJob, "createdAt" | "reel">,
	firstSeen: number
): number {
	return job.reel
		? Math.min(Date.parse(job.createdAt), firstSeen) + REEL_HOLD_MS
		: 0;
}

/** A few chests that open by themselves (#2281) show once there is a result. */
const startsQuiet = (job: BulkJob): boolean =>
	job.auto && isRunning(job) && job.done === 0 && job.total <= BULK_REEL_MAX;

export interface ToastJobs {
	jobs: BulkJob[];
	/** When the next held reel may show, or null. */
	nextAt: number | null;
}

/** The toast's rows: running jobs first, then the newest. */
export function toastJobs(
	jobs: readonly BulkJob[],
	{
		firstSeen,
		held,
		now,
	}: {
		firstSeen: ReadonlyMap<string, number>;
		/** Job ids and kinds this tab shows on the page itself. */
		held: ReadonlySet<string>;
		now: number;
	}
): ToastJobs {
	const shown: BulkJob[] = [];
	let nextAt: number | null = null;
	for (const job of jobs) {
		const elsewhere = held.has(job.id) || held.has(job.kind);
		if (job.seen || elsewhere || startsQuiet(job)) {
			continue;
		}
		const from = shownFrom(job, firstSeen.get(job.id) ?? now);
		if (from > now) {
			nextAt = Math.min(nextAt ?? from, from);
		} else {
			shown.push(job);
		}
	}
	shown.sort(
		(a, b) =>
			Number(isRunning(b)) - Number(isRunning(a)) ||
			Date.parse(b.createdAt) - Date.parse(a.createdAt)
	);
	return { jobs: shown, nextAt };
}

/**
 * The kinds with a job that ended between two answers of the list, whose
 * pages have to be read again. A job that ran and is gone from the list ended
 * and was looked at on another device.
 */
export function endedKinds(
	before: readonly BulkJob[] | undefined,
	now: readonly BulkJob[]
): BulkKind[] {
	if (!before) {
		return [];
	}
	const old = new Map(before.map((job) => [job.id, job]));
	const listed = new Map(now.map((job) => [job.id, job]));
	const kinds = new Set<BulkKind>();
	for (const job of before) {
		const after = listed.get(job.id);
		if (isRunning(job) && !(after && isRunning(after))) {
			kinds.add(job.kind);
		}
	}
	for (const job of now) {
		if (!(isRunning(job) || old.has(job.id))) {
			kinds.add(job.kind);
		}
	}
	return [...kinds];
}

/** The rewards of many contracts, the same thing as one amount. */
export function sumRewards(rewards: readonly HubReward[]): HubReward[] {
	const sums = new Map<string, HubReward>();
	for (const reward of rewards) {
		const { item, kind } = reward;
		const key = [kind, item?.quality, item?.id ?? item?.name].join("|");
		const sum = sums.get(key);
		sums.set(
			key,
			sum ? { ...sum, amount: sum.amount + reward.amount } : reward
		);
	}
	return [...sums.values()];
}
