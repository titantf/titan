// When a contract run becomes overdue: one rule for the overdue sweep
// (./contract-sweep.ts `sweepOverdueContracts`) and for the delayed job that runs
// that sweep at the exact time (apps/server/src/jobs/stream/arm-rules.ts).
import type { mongoose } from "@hype/db";
import {
	CONTRACT_FEES,
	DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
} from "@hype/game-contract";

import { contractInfos } from "./contract-info";

/** Run statuses that can still become overdue. */
export const OPEN_CONTRACT_STATUSES = ["active", "complete"] as const;

/** An open run is overdue (and charged) once its deadline plus the overdue grace passed. */
export const contractOverdueAt = (
	acceptedAt: Date,
	timeLimitSeconds: number
): Date =>
	new Date(
		acceptedAt.getTime() +
			(timeLimitSeconds + CONTRACT_FEES.overdueGraceSeconds) * 1000
	);

/**
 * The sweep closes a side run this long after its deadline, so the last points
 * made in time can still arrive first.
 */
export const SIDE_SWEEP_DELAY_SECONDS = 120;

/**
 * When the sweep has to look at a run; null when it is closed. A side run has
 * no days of grace: it ends at its deadline and frees its contract place (#6068).
 */
export function contractSweepAt(
	run: { acceptedAt: Date | null; category?: unknown; status?: unknown },
	timeLimitSeconds: number
): Date | null {
	const open = (OPEN_CONTRACT_STATUSES as readonly unknown[]).includes(
		run.status
	);
	if (!(open && run.acceptedAt)) {
		return null;
	}
	if (run.category !== "side") {
		return contractOverdueAt(run.acceptedAt, timeLimitSeconds);
	}
	return run.status === "active"
		? new Date(
				run.acceptedAt.getTime() +
					(timeLimitSeconds + SIDE_SWEEP_DELAY_SECONDS) * 1000
			)
		: null;
}

/**
 * Time limits (seconds) of several contracts, by contract id: the same ones the
 * sweep closes them with, so a class contract has the limit of its rank (#6288).
 */
export async function contractTimeLimits(
	contractIds: readonly mongoose.Types.ObjectId[]
): Promise<Map<string, number>> {
	const infos = await contractInfos(contractIds);
	return new Map(
		contractIds.map((id) => [
			String(id),
			infos.get(String(id))?.timeLimit ?? DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
		])
	);
}
