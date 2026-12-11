import { describe, expect, test } from "bun:test";
import type { ClipTiming } from "../src/timeline";
import { clipAt, clipTime, smoothstep } from "../src/timeline";

const timing: ClipTiming = {
	blend: 0.5,
	freezeAt: null,
	loop: false,
	speed: 1,
	start: 2,
};

describe("clipTime", () => {
	test("holds the last frame of a clip that does not loop", () => {
		expect(clipTime(1.5, 4, false)).toBe(1.5);
		expect(clipTime(9, 4, false)).toBe(4);
	});

	test("wraps a looping clip", () => {
		expect(clipTime(9, 4, true)).toBeCloseTo(1);
	});

	test("starts at the first frame", () => {
		expect(clipTime(-1, 4, true)).toBe(0);
		expect(clipTime(3, 0, true)).toBe(0);
	});
});

describe("clipAt", () => {
	test("stands in the pose before the clip starts", () => {
		expect(clipAt(timing, 4, 1)).toEqual({ time: 0, weight: 0 });
	});

	test("fades the clip in over the blend time", () => {
		const halfway = clipAt(timing, 4, 2.25);
		expect(halfway.time).toBeCloseTo(0.25);
		expect(halfway.weight).toBeCloseTo(0.5);
		expect(clipAt(timing, 4, 3).weight).toBe(1);
	});

	test("cuts straight in without a blend", () => {
		expect(clipAt({ ...timing, blend: 0 }, 4, 2.01).weight).toBe(1);
	});

	test("plays faster with speed", () => {
		expect(clipAt({ ...timing, speed: 2 }, 4, 3).time).toBeCloseTo(2);
	});

	test("a frozen clip holds its second whatever the clock", () => {
		const frozen = { ...timing, freezeAt: 1.25 };
		expect(clipAt(frozen, 4, 0)).toEqual({ time: 1.25, weight: 1 });
		expect(clipAt(frozen, 4, 30)).toEqual({ time: 1.25, weight: 1 });
		expect(clipAt({ ...timing, freezeAt: 10 }, 4, 0).time).toBe(4);
	});
});

test("smoothstep eases from 0 to 1", () => {
	expect(smoothstep(-1)).toBe(0);
	expect(smoothstep(0.5)).toBe(0.5);
	expect(smoothstep(2)).toBe(1);
	expect(smoothstep(0.25)).toBeLessThan(0.25);
});
