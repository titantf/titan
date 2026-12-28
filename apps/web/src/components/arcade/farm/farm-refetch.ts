// When the farm page and the Home widget ask the server for the farm again.
// Pure (bun-tested); `useFarmRefetch` in `use-farm.ts` runs the timer.
import type { FarmState } from "@hype/contracts/farm";
import { pollInterval } from "@/lib/query-policy";

/** A refresh that failed is tried again after twice this, or later. */
const RETRY_BASE_MS = 15_000;

/** The parts of the farm query that are read here. */
export interface FarmQueryState {
	error: unknown;
	failureCount: number;
	isFetching: boolean;
	status: string;
}

/**
 * Seconds until the farm changes without the player: the next drip, or the new
 * UTC day with its check-in and limits. A full tank has only the second one.
 */
export function farmChangesIn(
	farm: Pick<FarmState, "checkIn" | "nextDripInSeconds" | "serverTime">,
	elapsed: number
): number {
	// Rounded up: a question just before midnight still gets the old day.
	const newDay = Math.ceil(
		(Date.parse(farm.checkIn.nextAt) - Date.parse(farm.serverTime)) / 1000
	);
	const next = Math.min(newDay, farm.nextDripInSeconds ?? newDay);
	return Math.max(0, next - elapsed);
}

/**
 * Milliseconds until the farm is asked again, or null while the clock still
 * runs or an answer is on its way. A failed refresh leaves the clock at 0, so
 * the next one has to wait.
 */
export function askFarmAgainIn(
	seconds: number,
	{ error, failureCount, isFetching, status }: FarmQueryState
): number | null {
	if (seconds > 0 || isFetching) {
		return null;
	}
	if (status !== "error") {
		return 0;
	}
	return (
		pollInterval(RETRY_BASE_MS, {
			error,
			fetchFailureCount: failureCount,
			status,
		}) || RETRY_BASE_MS
	);
}
