/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	curvePath,
	growthAt,
	leanAt,
	multiplierTicks,
	niceAtLeast,
	PAD,
	scaleAt,
	secondsTo,
	secondTicks,
} from "./crash-scale";

const BOX = { height: 280, width: 400 };
const RATE = Math.log(1.08);
const MOMENTS = [0, 1, 5, 9, 20, 40, 60];

describe("scaleAt", () => {
	test("the plane stays in the drawing, however long the flight", () => {
		for (const seconds of MOMENTS) {
			const scale = scaleAt(BOX, RATE, seconds);
			const x = scale.x(seconds);
			const y = scale.y(growthAt(RATE, seconds));
			expect(x).toBeGreaterThanOrEqual(PAD.left);
			expect(x).toBeLessThan(BOX.width - PAD.right);
			expect(y).toBeGreaterThan(PAD.top);
			expect(y).toBeLessThanOrEqual(scale.base);
		}
	});

	test("the curve leaves the corner of the readout free", () => {
		for (const seconds of MOMENTS) {
			const scale = scaleAt(BOX, RATE, seconds);
			const at = Math.min(seconds, scale.xMax * 0.45);
			expect(scale.y(growthAt(RATE, at))).toBeGreaterThan(BOX.height * 0.45);
		}
	});
});

test("secondsTo is growthAt the other way round", () => {
	expect(secondsTo(RATE, growthAt(RATE, 12))).toBeCloseTo(12);
	expect(secondsTo(RATE, 1)).toBe(0);
	expect(secondsTo(RATE, 0.5)).toBe(0);
});

test("the path runs from one moment to the other", () => {
	const scale = scaleAt(BOX, RATE, 4);
	const points = curvePath(scale, 0, 4).slice(1).split("L");
	expect(points[0]).toBe(`${PAD.left.toFixed(2)},${scale.base.toFixed(2)}`);
	expect(points.at(-1)?.split(",")[0]).toBe(scale.x(4).toFixed(2));
});

describe("ticks", () => {
	test("steps are 1, 2 or 5 times a power of ten", () => {
		expect(niceAtLeast(0.3)).toBe(0.5);
		expect(niceAtLeast(2)).toBe(2);
		expect(niceAtLeast(7)).toBe(10);
		expect(niceAtLeast(24)).toBe(50);
	});

	test("a few round numbers, all on the axes", () => {
		for (const seconds of MOMENTS) {
			const scale = scaleAt(BOX, RATE, seconds);
			const up = multiplierTicks(scale);
			expect(up[0]).toBe(1);
			expect(new Set(up).size).toBe(up.length);
			expect(up.length).toBeLessThanOrEqual(6);
			expect(Math.max(...up)).toBeLessThanOrEqual(scale.yMax + 0.001);
			const along = secondTicks(scale);
			expect(along.length).toBeGreaterThan(0);
			expect(Math.max(...along)).toBeLessThanOrEqual(scale.xMax + 0.001);
		}
	});
});

test("the plane is level on the ground and climbs in the air", () => {
	const lean = (seconds: number) =>
		leanAt(BOX, scaleAt(BOX, RATE, seconds), seconds, true);
	expect(lean(0)).toBe(0);
	expect(lean(5)).toBeLessThan(0);
	expect(lean(60)).toBeGreaterThanOrEqual(-70);
});
