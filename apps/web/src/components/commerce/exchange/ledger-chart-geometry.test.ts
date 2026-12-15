/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { LedgerChartDay } from "@hype/contracts/ledger";

import {
	axisLabels,
	dateTicks,
	dayLabel,
	ledgerGeometry,
	nearestIndex,
	niceScale,
} from "./ledger-chart-geometry";

const day = (
	date: string,
	balance: number,
	inn = 0,
	out = 0
): LedgerChartDay => ({
	balance,
	date,
	in: inn,
	out,
});

describe("niceScale", () => {
	test("round gridlines that hold the range", () => {
		expect(niceScale(130, 980)).toEqual({
			hi: 1000,
			lo: 0,
			ticks: [0, 250, 500, 750, 1000],
		});
		const big = niceScale(1_204_000, 1_251_500);
		expect(big.lo).toBeLessThanOrEqual(1_204_000);
		expect(big.hi).toBeGreaterThanOrEqual(1_251_500);
		expect(big.ticks.length).toBeLessThanOrEqual(6);
	});

	test("whole-number gridlines on a small range", () => {
		expect(niceScale(220_300, 220_310).ticks).toEqual([
			220_300, 220_305, 220_310,
		]);
	});

	test("a flat line still gets a range, never below zero for a balance", () => {
		expect(niceScale(0, 0).lo).toBe(0);
		expect(niceScale(0, 0).hi).toBeGreaterThan(0);
		const flat = niceScale(500, 500);
		expect(flat.lo).toBeLessThan(500);
		expect(flat.hi).toBeGreaterThan(500);
	});
});

describe("ledgerGeometry", () => {
	test("one point per day, the line inside the box, bars against the busiest day", () => {
		const geo = ledgerGeometry([
			day("2026-12-01", 100),
			day("2026-12-02", 300, 250, 50),
			day("2026-12-03", 200, 0, 100),
		]);
		expect(geo.xs.map((x) => Math.round(x * 600))).toEqual([100, 300, 500]);
		expect(geo.ys.every((y) => y >= 0 && y <= 1)).toBe(true);
		// A higher balance sits higher (smaller y).
		expect(geo.ys[1]).toBeLessThan(geo.ys[2] ?? 0);
		expect(geo.ins).toEqual([0, 1, 0]);
		expect(geo.outs).toEqual([0, 0.2, 0.4]);
		expect(geo.line.startsWith("M")).toBe(true);
		expect(geo.area.endsWith("Z")).toBe(true);
	});

	test("no days, no line", () => {
		const geo = ledgerGeometry([]);
		expect(geo.line).toBe("");
		expect(geo.xs).toEqual([]);
	});
});

describe("reading the chart", () => {
	test("nearest day to the pointer", () => {
		expect(nearestIndex([0.1, 0.5, 0.9], 0.62)).toBe(1);
		expect(nearestIndex([0.1, 0.5, 0.9], 1)).toBe(2);
		expect(nearestIndex([], 0.3)).toBe(0);
	});

	test("UTC day labels, the last day always labelled", () => {
		expect(dayLabel("2026-12-03")).toBe("3 Dec");
		const days = Array.from({ length: 30 }, (_, i) =>
			day(`2026-11-${String(i + 1).padStart(2, "0")}`, i)
		);
		const ticks = dateTicks(
			days,
			days.map((_, i) => i / 30)
		);
		expect(ticks.length).toBeLessThanOrEqual(5);
		expect(ticks.at(-1)?.label).toBe("30 Nov");
	});
});

describe("gridline labels", () => {
	test("short form while the lines differ", () => {
		expect(axisLabels("xp", [0, 10_000, 20_000])).toEqual(["0", "10K", "20K"]);
		expect(axisLabels("credits", [0, 150_000])).toEqual(["$0", "$1,500"]);
	});

	test("full numbers when the short form repeats", () => {
		expect(axisLabels("xp", [220_290, 220_295, 220_300])).toEqual([
			"220,290",
			"220,295",
			"220,300",
		]);
		expect(axisLabels("credits", [5_000_000, 5_000_500])).toEqual([
			"$50,000",
			"$50,005",
		]);
	});
});
