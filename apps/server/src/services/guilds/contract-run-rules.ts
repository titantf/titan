// When a run of a picked guild contract counts (./contract-bars): whether it
// belongs to the pick, and when it earned its points.
import type { ObjectId } from "./guards";

export const DONE_STATUSES = new Set<string>(["complete", "rewarded"]);

/** A run as the bars read it. */
export interface RunLean {
	_id: ObjectId;
	acceptedAt: Date;
	completedAt?: Date | null;
	contractId: ObjectId;
	score?: number;
	status: string;
	userId: ObjectId;
	weekMark?: { points: number; weekStart: Date } | null;
}

/**
 * Whether a run belongs to a pick made at `pickMs`: started at or after the
 * pick, or started before it and still open then (still running, or finished
 * after the pick), so a member already on the contract need not drop it (#797).
 * A run finished before the pick stays out, also when it is claimed or tracked
 * later: its points went to the week it was finished in.
 */
export function openAtPick(
	run: Pick<RunLean, "acceptedAt" | "completedAt" | "status">,
	pickMs: number
): boolean {
	return (
		run.acceptedAt.getTime() >= pickMs ||
		run.status === "active" ||
		(run.completedAt?.getTime() ?? 0) >= pickMs
	);
}

/**
 * When a run earned its points, for the wait of a new member: when it was
 * finished, or `untilMs` while it was still open then. Not when it was taken:
 * who took one just before the wait was over got nothing for it (#5445).
 */
export function earnedAt(run: RunLean, untilMs: number): number {
	return DONE_STATUSES.has(run.status)
		? Math.min((run.completedAt ?? run.acceptedAt).getTime(), untilMs)
		: untilMs;
}
