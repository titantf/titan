import { describe, expect, test } from "bun:test";
import type { PaceInput } from "./pace";
import { estimatePace } from "./pace";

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
