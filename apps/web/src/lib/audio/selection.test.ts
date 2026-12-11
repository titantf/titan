/// <reference types="bun" />

/** The cut window and the waveform's view: limits, nudging, resizing, zoom. */
import { describe, expect, test } from "bun:test";

import {
	clampSelection,
	formatClock,
	moveSelection,
	nudgeSamples,
	resizeSelection,
	revealSelection,
	zoomView,
} from "./selection";

const RATE = 8000;

describe("the cut window", () => {
	const limits = { max: 5 * RATE, min: 0.3 * RATE, total: 60 * RATE };

	test("stays inside the source and the kind's limits", () => {
		expect(clampSelection({ length: 9 * RATE, start: -50 }, limits)).toEqual({
			length: 5 * RATE,
			start: 0,
		});
		expect(clampSelection({ length: 10, start: 70 * RATE }, limits)).toEqual({
			length: 0.3 * RATE,
			start: 60 * RATE - 0.3 * RATE,
		});
		// A source shorter than the maximum: the whole source at most.
		expect(
			clampSelection(
				{ length: 5 * RATE, start: 100 },
				{ ...limits, total: 2 * RATE }
			)
		).toEqual({ length: 2 * RATE, start: 0 });
	});

	test("arrow keys move 50 ms, with shift 500 ms", () => {
		expect(nudgeSamples(44_100, false)).toBe(2205);
		expect(nudgeSamples(44_100, true)).toBe(22_050);
		const at = { length: 2 * RATE, start: 10 * RATE };
		expect(moveSelection(at, nudgeSamples(RATE, false), limits).start).toBe(
			10 * RATE + 400
		);
		expect(moveSelection(at, -nudgeSamples(RATE, true), limits).start).toBe(
			10 * RATE - 4000
		);
		expect(moveSelection(at, -99 * RATE, limits).start).toBe(0);
		expect(moveSelection(at, 99 * RATE, limits).start).toBe(58 * RATE);
	});

	test("dragging an edge resizes between the minimum and the maximum", () => {
		const at = { length: 2 * RATE, start: 10 * RATE };
		expect(resizeSelection(at, "end", 13 * RATE, limits)).toEqual({
			length: 3 * RATE,
			start: 10 * RATE,
		});
		expect(resizeSelection(at, "end", 30 * RATE, limits).length).toBe(5 * RATE);
		expect(resizeSelection(at, "end", 0, limits).length).toBe(0.3 * RATE);
		// The start edge moves; the end stays at 12 s.
		expect(resizeSelection(at, "start", 9 * RATE, limits)).toEqual({
			length: 3 * RATE,
			start: 9 * RATE,
		});
		expect(resizeSelection(at, "start", 0, limits)).toEqual({
			length: 5 * RATE,
			start: 7 * RATE,
		});
		expect(resizeSelection(at, "start", 20 * RATE, limits)).toEqual({
			length: 0.3 * RATE,
			start: 12 * RATE - 0.3 * RATE,
		});
	});

	test("zoom keeps the point under the cursor; the view follows the window", () => {
		const total = 60 * RATE;
		const view = { from: 0, to: total };
		const zoomed = zoomView(view, 2, 30 * RATE, total, RATE);
		expect(zoomed).toEqual({ from: 15 * RATE, to: 45 * RATE });
		expect(zoomView(zoomed, 1000, 30 * RATE, total, RATE).to - 30 * RATE).toBe(
			RATE / 2
		);
		expect(zoomView(zoomed, 0.001, 30 * RATE, total, RATE)).toEqual(view);
		const followed = revealSelection(
			zoomed,
			{ length: 2 * RATE, start: 50 * RATE },
			total
		);
		expect(followed).toEqual({ from: 22 * RATE, to: 52 * RATE });
		expect(
			revealSelection(zoomed, { length: 2 * RATE, start: 20 * RATE }, total)
		).toBe(zoomed);
	});

	test("clock format", () => {
		expect(formatClock(0)).toBe("0:00.0");
		expect(formatClock(83.44)).toBe("1:23.4");
		expect(formatClock(59.96)).toBe("1:00.0");
	});
});
