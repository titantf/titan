/**
 * Contract clocks and estimates, shared by the API and every client so the
 * site, the API and the overdue sweep can never disagree on a time:
 *
 * - `contractClock`: deadline and end of the grace time of a run;
 * - `formatSpan`: time left, cut down and never rounded up ("1 d 12 h",
 *   not "2 days");
 * - `fractionDone` + `estimatePace`: the "about X left at your pace" line.
 *
 * The in-game estimate (`titan-contracts/format.sp`) follows the same
 * `PACE_RULES`; `scripts/game/parity.test.ts` pins the copies there.
 */

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const YEAR = 365 * DAY;

/* --------------------------------- clocks ---------------------------------- */

/** job: the restocking board. side: short, free to drop, no late fee. class: ranked, level-gated. */
export const CONTRACT_CATEGORIES = ["job", "side", "class"] as const;
export type ContractCategory = (typeof CONTRACT_CATEGORIES)[number];

/** Class contract ranks, lowest first. */
export const CLASS_TIERS = [
	"s",
	"ss",
	"sss",
	"grand",
	"year10",
	"year100",
] as const;
export type ClassTier = (typeof CLASS_TIERS)[number];

/**
 * After the deadline a job or class run stays open this long (2 days); then
 * the late fee is charged and the run ends. A run that is finished is never
 * charged, claimed or not. Equal to `CONTRACT_FEES.overdueGraceSeconds` of
 * `@hype/game-contract` (pinned by a server test).
 */
export const CONTRACT_GRACE_SECONDS = 172_800;

export interface ContractClock {
	deadlineMs: number;
	/** Null: the run ends at the deadline at no cost (side contracts). */
	graceEndsAtMs: number | null;
}

export function contractClock(input: {
	acceptedAt: Date | number;
	category: ContractCategory;
	timeLimitSeconds: number;
}): ContractClock {
	const start =
		typeof input.acceptedAt === "number"
			? input.acceptedAt
			: input.acceptedAt.getTime();
	const deadlineMs = start + Math.max(0, input.timeLimitSeconds) * SECOND;
	return {
		deadlineMs,
		graceEndsAtMs:
			input.category === "side"
				? null
				: deadlineMs + CONTRACT_GRACE_SECONDS * SECOND,
	};
}

/** Whole seconds from `nowMs` to `endMs`, cut down; negative once passed. */
export const secondsUntil = (endMs: number, nowMs: number): number =>
	Math.trunc((endMs - nowMs) / SECOND);

/** Longest quest report (the in-game `!rq <message>` limit). */
export const QUEST_REPORT_MAX = 256;

export const QUEST_REPORT_REASONS = [
	"no-count",
	"wrong-count",
	"impossible",
	"too-hard",
	"other",
] as const;
export type QuestReportReason = (typeof QUEST_REPORT_REASONS)[number];

/** What the player picks, and how staff read it on the reported quests list. */
export const QUEST_REPORT_LABELS: Record<QuestReportReason, string> = {
	impossible: "It cannot be done on our servers",
	"no-count": "Progress does not count",
	other: "Something else",
	"too-hard": "Too hard for the reward",
	"wrong-count": "It counts the wrong thing",
};

/* -------------------------------- wording ---------------------------------- */

const join = (a: number, unitA: string, b: number, unitB: string) =>
	b > 0 ? `${a} ${unitA} ${b} ${unitB}` : `${a} ${unitA}`;

/**
 * The two largest units of a time span, cut down: "9 y 300 d", "1 d 4 h",
 * "5 h 12 min", "42 min", "9 min 30 s", "45 s". Zero or less is "0 s".
 */
export function formatSpan(ms: number): string {
	const t = Math.max(0, Math.floor(ms / SECOND)) * SECOND;
	if (t >= YEAR) {
		return join(Math.floor(t / YEAR), "y", Math.floor((t % YEAR) / DAY), "d");
	}
	if (t >= DAY) {
		return join(Math.floor(t / DAY), "d", Math.floor((t % DAY) / HOUR), "h");
	}
	if (t >= HOUR) {
		return join(
			Math.floor(t / HOUR),
			"h",
			Math.floor((t % HOUR) / MINUTE),
			"min"
		);
	}
	if (t >= 10 * MINUTE) {
		return `${Math.floor(t / MINUTE)} min`;
	}
	if (t >= MINUTE) {
		return join(
			Math.floor(t / MINUTE),
			"min",
			Math.floor((t % MINUTE) / SECOND),
			"s"
		);
	}
	return `${t / SECOND} s`;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * A rough length for an estimate: "about 5 min" (never less), to 5 minutes
 * under an hour and a half, to the hour under a day and a half, then days,
 * months and years.
 */
export function formatAbout(seconds: number): string {
	const s = Math.max(0, seconds);
	if (s < 90 * 60) {
		return `about ${Math.max(5, Math.round(s / 300) * 5)} min`;
	}
	if (s < 36 * 3600) {
		return `about ${Math.round(s / 3600)} h`;
	}
	if (s < 60 * 86_400) {
		return `about ${plural(Math.round(s / 86_400), "day")}`;
	}
	if (s < 2 * 365 * 86_400) {
		return `about ${plural(Math.round(s / (30 * 86_400)), "month")}`;
	}
	return `about ${plural(Math.round(s / (365 * 86_400)), "year")}`;
}

/** How often a countdown has to redraw to stay true, in ms. */
export const tickFor = (msLeft: number): number =>
	msLeft < 10 * MINUTE ? SECOND : 10 * SECOND;

/** Share of a time limit still left, 0 to 1. A missing start counts as full. */
export function shareLeft(
	startMs: number | null,
	endMs: number,
	nowMs: number
): number {
	if (startMs === null || endMs <= startMs) {
		return nowMs < endMs ? 1 : 0;
	}
	return Math.min(1, Math.max(0, (endMs - nowMs) / (endMs - startMs)));
}

/* --------------------------------- progress -------------------------------- */

export interface ProgressInput {
	mode: "tasks" | "score";
	score: number;
	scoreGoal: number;
	tasks: readonly { goal: number; progress: number }[];
}

/**
 * Share done, 0 to 1. Every task weighs the same (2,000 cart units do not
 * drown 4 captures); a score contract is its score against the goal.
 */
export function fractionDone(c: ProgressInput): number {
	if (c.mode === "score") {
		return c.scoreGoal > 0 ? Math.min(1, c.score / c.scoreGoal) : 0;
	}
	if (c.tasks.length === 0) {
		return 0;
	}
	const sum = c.tasks.reduce(
		(total, t) => total + (t.goal > 0 ? Math.min(1, t.progress / t.goal) : 1),
		0
	);
	return sum / c.tasks.length;
}

/* ---------------------------------- pace ----------------------------------- */

export const PACE_RULES = {
	/** Under this share done there is nothing to measure a pace from. */
	minFraction: 0.05,
	/** Under this much measured time (s) the pace is noise. */
	minMeasuredSeconds: 120,
	/** No progress for this long (ms): the old pace no longer says anything. */
	stalledAfterMs: 48 * HOUR,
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
			/** Time still needed at the same pace, in seconds, counted from now. */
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

/**
 * The estimate. The time still needed is counted from now (the old in-game
 * line added it to the accept time, so it was early by the time already
 * spent), and there is none without something to measure.
 */
export function estimatePace(input: PaceInput): Pace {
	const { fraction, nowMs, startedAtMs } = input;
	if (fraction >= 1) {
		return { kind: "none", reason: "done" };
	}
	if (startedAtMs === null || nowMs <= startedAtMs) {
		return { kind: "none", reason: "not-started" };
	}
	const wallSeconds = (nowMs - startedAtMs) / SECOND;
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
		input.deadlineMs === null ? null : (input.deadlineMs - nowMs) / SECOND;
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
