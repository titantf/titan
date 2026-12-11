import { describe, expect, test } from "bun:test";
import type { PaceInput } from "./contract-time";
import {
	CONTRACT_GRACE_SECONDS,
	contractClock,
	DAY,
	estimatePace,
	formatAbout,
	formatSpan,
	fractionDone,
	HOUR,
	MINUTE,
	SECOND,
	secondsUntil,
	shareLeft,
	tickFor,
} from "./contract-time";

describe("formatSpan", () => {
	test("keeps the two largest units and cuts down", () => {
		expect(formatSpan(DAY + 4 * HOUR + 59 * MINUTE)).toBe("1 d 4 h");
		expect(formatSpan(5 * HOUR + 12 * MINUTE + 40 * SECOND)).toBe("5 h 12 min");
		expect(formatSpan(42 * MINUTE + 59 * SECOND)).toBe("42 min");
		expect(formatSpan(9 * MINUTE + 30 * SECOND)).toBe("9 min 30 s");
		expect(formatSpan(45 * SECOND + 999)).toBe("45 s");
	});

	test("never rounds a deadline up", () => {
		// The old label read "in 2 days" here.
		expect(formatSpan(2 * DAY - SECOND)).toBe("1 d 23 h");
		expect(formatSpan(HOUR - SECOND)).toBe("59 min");
	});

	test("drops a zero second unit", () => {
		expect(formatSpan(3 * DAY)).toBe("3 d");
		expect(formatSpan(2 * HOUR)).toBe("2 h");
		expect(formatSpan(MINUTE)).toBe("1 min");
	});

	test("years for the long class contracts", () => {
		expect(formatSpan(10 * 365 * DAY - 65 * DAY)).toBe("9 y 300 d");
	});

	test("zero and the past are 0 s", () => {
		expect(formatSpan(0)).toBe("0 s");
		expect(formatSpan(-5 * MINUTE)).toBe("0 s");
	});
});

describe("formatAbout", () => {
	test("is coarse and never under 5 minutes", () => {
		expect(formatAbout(20)).toBe("about 5 min");
		expect(formatAbout(38 * 60)).toBe("about 40 min");
		expect(formatAbout(3.4 * 3600)).toBe("about 3 h");
		expect(formatAbout(36 * 3600)).toBe("about 2 days");
		expect(formatAbout(86_400 * 1.4)).toBe("about 34 h");
		expect(formatAbout(90 * 86_400)).toBe("about 3 months");
		expect(formatAbout(9.6 * 365 * 86_400)).toBe("about 10 years");
	});
});

describe("tickFor", () => {
	test("every second in the last ten minutes, else every ten", () => {
		expect(tickFor(9 * MINUTE)).toBe(SECOND);
		expect(tickFor(2 * HOUR)).toBe(10 * SECOND);
	});
});

describe("shareLeft", () => {
	test("is the share of the time limit still to run", () => {
		expect(shareLeft(0, 100, 25)).toBe(0.75);
		expect(shareLeft(0, 100, 250)).toBe(0);
		expect(shareLeft(0, 100, -10)).toBe(1);
	});

	test("without a start it is all or nothing", () => {
		expect(shareLeft(null, 100, 10)).toBe(1);
		expect(shareLeft(null, 100, 100)).toBe(0);
	});
});

const H = 3_600_000;
const base: PaceInput = {
	deadlineMs: 72 * H,
	fraction: 0.5,
	lastProgressAtMs: null,
	nowMs: 10 * H,
	playedSeconds: null,
	startedAtMs: 0,
};

describe("estimatePace", () => {
	test("counts the time still needed from now, not from the start", () => {
		// Half done after 10 hours: 10 more hours from now. The in-game line
		// added those 10 hours to the accept time and so said "now".
		const pace = estimatePace(base);
		expect(pace).toMatchObject({
			basis: "clock",
			kind: "eta",
			secondsLeft: 36_000,
			verdict: "on-pace",
		});
	});

	test("uses play time when the server sends it", () => {
		const pace = estimatePace({ ...base, fraction: 0.25, playedSeconds: 3600 });
		expect(pace).toMatchObject({
			basis: "play",
			measuredSeconds: 3600,
			secondsLeft: 10_800,
		});
	});

	test("the verdict follows the wall clock, play time included", () => {
		// 10% in 20 h of wall time: 180 h more at these habits, 52 h on the clock.
		const late = estimatePace({
			...base,
			fraction: 0.1,
			nowMs: 20 * H,
			playedSeconds: 2 * 3600,
		});
		expect(late).toMatchObject({ secondsLeft: 64_800, verdict: "behind" });
		// 40% in 24 h: 36 h more, 48 h on the clock.
		const fine = estimatePace({ ...base, fraction: 0.4, nowMs: 24 * H });
		expect(fine).toMatchObject({ verdict: "on-pace" });
		// 35% in 24 h: about 44.6 h more of 48 h.
		const tight = estimatePace({ ...base, fraction: 0.35, nowMs: 24 * H });
		expect(tight).toMatchObject({ verdict: "tight" });
	});

	test("behind when even non-stop play is not enough", () => {
		const pace = estimatePace({
			...base,
			deadlineMs: 11 * H,
			fraction: 0.5,
			playedSeconds: 2 * 3600,
		});
		expect(pace).toMatchObject({ secondsLeft: 7200, verdict: "behind" });
	});

	test("no verdict without a deadline or after it", () => {
		expect(estimatePace({ ...base, deadlineMs: null })).toMatchObject({
			kind: "eta",
			verdict: null,
		});
		expect(estimatePace({ ...base, deadlineMs: 9 * H })).toMatchObject({
			kind: "eta",
			verdict: null,
		});
	});

	test("says nothing when there is nothing to go on", () => {
		expect(estimatePace({ ...base, fraction: 1 })).toEqual({
			kind: "none",
			reason: "done",
		});
		expect(estimatePace({ ...base, startedAtMs: null })).toEqual({
			kind: "none",
			reason: "not-started",
		});
		// The in-game line pretended a pace of 10% here.
		expect(estimatePace({ ...base, fraction: 0 })).toEqual({
			kind: "none",
			reason: "early",
		});
		expect(estimatePace({ ...base, fraction: 0.04 })).toEqual({
			kind: "none",
			reason: "early",
		});
		expect(estimatePace({ ...base, playedSeconds: 60 })).toEqual({
			kind: "none",
			reason: "early",
		});
	});

	test("an old pace is dropped after two days without progress", () => {
		expect(
			estimatePace({ ...base, lastProgressAtMs: 0, nowMs: 49 * H })
		).toEqual({ kind: "none", reason: "stalled" });
		expect(estimatePace({ ...base, lastProgressAtMs: 9 * H }).kind).toBe("eta");
	});
});

describe("time left on the board (website said 'in 2 days' for 36 hours)", () => {
	test("36 hours read as 1 d 12 h, never rounded up to 2 days", () => {
		expect(formatSpan(36 * HOUR)).toBe("1 d 12 h");
		expect(formatSpan(47 * HOUR + 59 * MINUTE)).toBe("1 d 23 h");
	});
	test("secondsUntil cuts down and goes negative once passed", () => {
		expect(secondsUntil(10_999, 0)).toBe(10);
		expect(secondsUntil(0, 1500)).toBe(-1);
	});
});

describe("contractClock", () => {
	const accepted = Date.UTC(2026, 11, 1, 12);
	test("jobs and class contracts: deadline + 2 days of grace", () => {
		for (const category of ["job", "class"] as const) {
			const clock = contractClock({
				acceptedAt: new Date(accepted),
				category,
				timeLimitSeconds: 3 * 86_400,
			});
			expect(clock.deadlineMs).toBe(accepted + 3 * DAY);
			expect(clock.graceEndsAtMs).toBe(
				accepted + 3 * DAY + CONTRACT_GRACE_SECONDS * SECOND
			);
		}
	});
	test("side contracts end at the deadline with no grace", () => {
		const clock = contractClock({
			acceptedAt: accepted,
			category: "side",
			timeLimitSeconds: 900,
		});
		expect(clock).toEqual({
			deadlineMs: accepted + 15 * MINUTE,
			graceEndsAtMs: null,
		});
	});
});

describe("fractionDone", () => {
	test("every task weighs the same", () => {
		const f = fractionDone({
			mode: "tasks",
			score: 0,
			scoreGoal: 0,
			tasks: [
				{ goal: 2000, progress: 1000 },
				{ goal: 4, progress: 4 },
			],
		});
		expect(f).toBeCloseTo(0.75, 5);
	});
	test("score contracts use the score; no tasks is 0", () => {
		expect(
			fractionDone({ mode: "score", score: 250, scoreGoal: 1000, tasks: [] })
		).toBe(0.25);
		expect(
			fractionDone({ mode: "tasks", score: 0, scoreGoal: 0, tasks: [] })
		).toBe(0);
	});
});

describe("estimatePace counts the time still needed from now", () => {
	test("half done in 10 h: about 10 h more, not 10 h after the start", () => {
		const pace = estimatePace({
			deadlineMs: 72 * HOUR,
			fraction: 0.5,
			lastProgressAtMs: null,
			nowMs: 10 * HOUR,
			playedSeconds: null,
			startedAtMs: 0,
		});
		expect(pace.kind === "eta" && pace.secondsLeft).toBe(10 * 3600);
	});
});
