// "About X left at your pace": when the hub may say it, and what it means.
//
// The in-game estimate (titan-contracts/format.sp) worked out the time still
// needed and then added it to the moment the contract was accepted, so it was
// early by exactly the time already spent. It also summed raw task points
// (2,000 cart units next to 4 captures) and pretended a pace of 10% while
// there was no progress. Here the time still needed is counted from now, the
// tasks weigh the same, and there is no estimate without something to go on.

export const PACE_RULES = {
	/** Under this share done there is nothing to measure a pace from. */
	minFraction: 0.05,
	/** Under this much measured time (s) the pace is noise. */
	minMeasuredSeconds: 120,
	/** No progress for this long (ms): the old pace no longer says anything. */
	stalledAfterMs: 48 * 3_600_000,
	/** Needing more than this share of the time left is "tight". */
	tightFrom: 0.8,
} as const;

export type PaceVerdict = "on-pace" | "tight" | "behind";

export type Pace =
	| { kind: "none"; reason: "done" | "not-started" | "early" | "stalled" }
	| {
			/** play: time on the servers. clock: wall time, time away included. */
			basis: "play" | "clock";
			fraction: number;
			kind: "eta";
			/** The time the share done so far took, in seconds. */
			measuredSeconds: number;
			/** Time still needed at the same pace, in seconds, from now. */
			secondsLeft: number;
			/** Against the deadline. Null: no deadline, or it has passed. */
			verdict: PaceVerdict | null;
	  };

export interface PaceInput {
	deadlineMs: number | null;
	/** Share done, 0 to 1 (see `fractionDone`). */
	fraction: number;
	lastProgressAtMs: number | null;
	nowMs: number;
	/** Seconds played since the start. Null: not tracked. */
	playedSeconds: number | null;
	startedAtMs: number | null;
}

function verdictOf(
	wallSecondsLeft: number,
	secondsLeft: number,
	secondsToDeadline: number
): PaceVerdict {
	// Not even playing without a break would do it.
	if (secondsLeft > secondsToDeadline || wallSecondsLeft > secondsToDeadline) {
		return "behind";
	}
	return wallSecondsLeft > secondsToDeadline * PACE_RULES.tightFrom
		? "tight"
		: "on-pace";
}

export function estimatePace(input: PaceInput): Pace {
	const { fraction, nowMs, startedAtMs } = input;
	if (fraction >= 1) {
		return { kind: "none", reason: "done" };
	}
	if (startedAtMs === null || nowMs <= startedAtMs) {
		return { kind: "none", reason: "not-started" };
	}
	const wallSeconds = (nowMs - startedAtMs) / 1000;
	const basis = input.playedSeconds === null ? "clock" : "play";
	const measuredSeconds = input.playedSeconds ?? wallSeconds;
	if (
		fraction < PACE_RULES.minFraction ||
		measuredSeconds < PACE_RULES.minMeasuredSeconds
	) {
		return { kind: "none", reason: "early" };
	}
	if (
		input.lastProgressAtMs !== null &&
		nowMs - input.lastProgressAtMs > PACE_RULES.stalledAfterMs
	) {
		return { kind: "none", reason: "stalled" };
	}
	const ratio = (1 - fraction) / fraction;
	const secondsLeft = measuredSeconds * ratio;
	const secondsToDeadline =
		input.deadlineMs === null ? null : (input.deadlineMs - nowMs) / 1000;
	return {
		basis,
		fraction,
		kind: "eta",
		measuredSeconds,
		secondsLeft,
		verdict:
			secondsToDeadline === null || secondsToDeadline <= 0
				? null
				: verdictOf(wallSeconds * ratio, secondsLeft, secondsToDeadline),
	};
}
