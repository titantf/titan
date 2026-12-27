/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	chartGeometry,
	chartTimeLabel,
	peakLabel,
	pluralUnit,
} from "./sparkline-geometry";

const box = { height: 160, padX: 4, padY: 8, width: 600 };

describe("chartGeometry", () => {
	test("a single point draws a full-width horizontal line and area", () => {
		const { line, area } = chartGeometry([5], box);
		expect(line).toBe("M4.0,8.0 L596.0,8.0");
		expect(area).toBe("M4.0,8.0 L596.0,8.0 L596.0,160 L4.0,160 Z");
	});

	test("an all-zero series sits on the baseline", () => {
		const { line } = chartGeometry([0, 0], box);
		expect(line).toBe("M4.0,152.0 L596.0,152.0");
	});

	test("several points are spread across the width", () => {
		const { line, step } = chartGeometry([0, 10, 5], box);
		expect(step).toBe(296);
		expect(line).toBe("M4.0,152.0 L300.0,8.0 L596.0,80.0");
	});
});

describe("peakLabel", () => {
	test("reports the real peak, not the scale floor", () => {
		expect(peakLabel([0, 0, 0], "players")).toBe("peak 0 players");
	});
	test("singular unit for 1", () => {
		expect(peakLabel([0, 1], "players")).toBe("peak 1 player");
		expect(pluralUnit(2, "players")).toBe("players");
	});
	test("a large peak has its thousands apart", () => {
		expect(peakLabel([724_657, 3], "damage")).toBe("peak 724,657 damage");
	});
});

describe("chartTimeLabel", () => {
	test("pre-hydration label is deterministic (explicit locale, UTC)", () => {
		expect(chartTimeLabel("2026-01-02T15:04:00Z", false)).toBe("15:04 UTC");
	});
});
