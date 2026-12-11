/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	clampSteps,
	FRAME_MS,
	inkTarget,
	inkWidth,
	LEAD_MS,
	layout,
	METRICS,
	MOVE_MS,
	makeDots,
	nextStep,
	previousStep,
	RISE_MS,
	settleFrame,
	startMove,
	trackWidth,
	wakeOf,
	waveAlive,
	waveScale,
} from "./motion";

const { md } = METRICS;

describe("which step comes next", () => {
	test("a looping row wraps both ways", () => {
		expect(nextStep(0, 3, true)).toBe(1);
		expect(nextStep(2, 3, true)).toBe(0);
		expect(previousStep(0, 3, true)).toBe(2);
		expect(previousStep(2, 3, true)).toBe(1);
	});

	test("a row that does not loop ends", () => {
		expect(nextStep(1, 3, false)).toBe(2);
		expect(nextStep(2, 3, false)).toBeNull();
		expect(previousStep(0, 3, false)).toBeNull();
	});

	test("one slide has nowhere to go", () => {
		expect(nextStep(0, 1, true)).toBeNull();
		expect(previousStep(0, 1, true)).toBeNull();
	});

	test("two steps are enough, eight are the most", () => {
		expect(clampSteps(2)).toBe(2);
		expect(clampSteps(1)).toBe(2);
		expect(clampSteps(12)).toBe(8);
	});
});

describe("layout", () => {
	test("the current step is the wide slot and the row keeps its width", () => {
		for (const at of [0, 1, 2]) {
			const slots = layout(md, 3, at);
			const widths = slots.map(([left, right]) => right - left);
			expect(widths[at]).toBe(md.bar);
			expect(widths.filter((width) => width === md.dot)).toHaveLength(2);
			expect(slots.at(-1)?.[1]).toBe(trackWidth(md, 3));
		}
	});

	test("slots never overlap", () => {
		const slots = layout(METRICS.sm, 5, 3);
		for (let i = 1; i < slots.length; i += 1) {
			expect(slots[i]?.[0]).toBe((slots[i - 1]?.[1] ?? 0) + METRICS.sm.gap);
		}
	});
});

describe("ink", () => {
	test("visited steps are full, the current one is the fill", () => {
		expect(inkTarget(0, 2, 0.4)).toBe(1);
		expect(inkTarget(2, 2, 0.4)).toBe(0.4);
		expect(inkTarget(3, 2, 0.4)).toBe(0);
	});

	test("a fill starting is a dot of ink, not a sliver", () => {
		expect(inkWidth(md, md.bar, 0)).toBe(0);
		expect(inkWidth(md, md.bar, 0.01)).toBe(md.dot);
		expect(inkWidth(md, md.bar, 1)).toBe(md.bar);
	});

	test("dots start at rest for their step", () => {
		const dots = makeDots(md, 4, 2);
		expect(dots.map((dot) => dot.ink)).toEqual([1, 1, 0, 0]);
		expect(dots[2]?.r.x).toBe((dots[2]?.l.x ?? 0) + md.bar);
	});
});

describe("a change of step", () => {
	test("every edge arrives at its new slot when the move ends", () => {
		const dots = makeDots(md, 4, 0);
		const wave = startMove(dots, md, 0, 3, 1000);
		expect(wave).toEqual({ from: 0, origin: 3, t0: 1000 });

		// Half way, nothing has arrived and nothing overlaps.
		expect(settleFrame(dots, md, 3, 0, 1, 1000 + MOVE_MS / 2, false)).toBe(
			true
		);
		for (let i = 1; i < dots.length; i += 1) {
			expect(dots[i]?.l.x ?? 0).toBeGreaterThan(dots[i - 1]?.r.x ?? 0);
		}

		let now = 1000 + MOVE_MS;
		let busy = settleFrame(dots, md, 3, 0, 1, now, false);
		// The ink of the visited dots eases in after the edges land.
		for (let frame = 0; busy && frame < 600; frame += 1) {
			now += FRAME_MS;
			busy = settleFrame(dots, md, 3, 0, 1, now, false);
		}
		expect(busy).toBe(false);
		const slots = layout(md, 4, 3);
		expect(dots.map((dot) => [dot.l.x, dot.r.x])).toEqual(
			slots.map(([left, right]) => [left, right])
		);
		expect(dots.map((dot) => dot.ink)).toEqual([1, 1, 1, 0]);
	});

	test("reduced motion lands at once", () => {
		const dots = makeDots(md, 3, 0);
		expect(settleFrame(dots, md, 2, 1, 1, 0, true)).toBe(false);
		expect(dots[2]?.r.x).toBe(trackWidth(md, 3));
		expect(dots.map((dot) => dot.ink)).toEqual([1, 1, 1]);
	});

	test("wrapping to the first step drains the row", () => {
		const dots = makeDots(md, 3, 2);
		startMove(dots, md, 2, 0, 0);
		let now = 0;
		let busy = true;
		for (let frame = 0; busy && frame < 600; frame += 1) {
			now += FRAME_MS;
			busy = settleFrame(dots, md, 0, 0, 1, now, false);
		}
		expect(busy).toBe(false);
		expect(dots.map((dot) => dot.ink)).toEqual([0, 0, 0]);
		expect(dots[0]?.r.x).toBe(md.bar);
	});
});

describe("the wave", () => {
	const wake = wakeOf(1);
	const wave = { from: 0, origin: 2, t0: 0 };

	test("only the dots the bar crossed stand up, in order, the landing last", () => {
		const peak = (delay: number) => LEAD_MS + delay + RISE_MS / 2;
		expect(waveScale(wave, wake, 0, peak(0))).toBeGreaterThan(1);
		expect(waveScale(wave, wake, 1, peak(wake.stagger))).toBeGreaterThan(1);
		expect(waveScale(wave, wake, 2, peak(2 * wake.stagger))).toBeGreaterThan(1);
		// The landing has not started when the first dot peaks.
		expect(waveScale(wave, wake, 2, LEAD_MS + 1)).toBe(1);
		// A dot outside the crossing never moves.
		expect(waveScale(wave, wake, 3, peak(0))).toBe(1);
	});

	test("it ends, and a row without a wave is at rest", () => {
		expect(waveAlive(wave, wake, 100)).toBe(true);
		expect(waveAlive(wave, wake, 5000)).toBe(false);
		expect(waveScale(null, wake, 0, 100)).toBe(1);
		expect(waveScale(wave, wake, 0, 5000)).toBe(1);
	});
});
