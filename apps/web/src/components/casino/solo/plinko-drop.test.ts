/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { PLINKO_ROWS } from "@hype/contracts/plinko-rules";

import {
	BOARD_HEIGHT,
	BOARD_WIDTH,
	contactY,
	GAP,
	PEGS,
	planDrop,
	rowAt,
	slotText,
} from "./plinko-drop";

const all = (step: number) => Array.from({ length: PLINKO_ROWS }, () => step);
const MIXED = [1, 0, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1];

describe("planDrop", () => {
	test("lands in the slot of the server: the times it went right", () => {
		expect(planDrop(all(0)).slot).toBe(0);
		expect(planDrop(all(1)).slot).toBe(12);
		expect(planDrop(MIXED).slot).toBe(7);
	});

	test("ends over the middle of that slot", () => {
		for (const path of [all(0), all(1), MIXED]) {
			const { slot, xs } = planDrop(path);
			const middle = (BOARD_WIDTH - 13 * GAP) / 2 + (slot + 0.5) * GAP;
			expect(xs.at(-1)).toBeCloseTo(middle);
		}
	});

	test("touches one peg of the board in each row", () => {
		const { pegs, xs, ys } = planDrop(MIXED);
		expect(pegs).toHaveLength(PLINKO_ROWS);
		for (const [row, id] of pegs.entries()) {
			const peg = PEGS.find((one) => one.id === id);
			expect(peg?.x).toBeCloseTo(xs[1 + row * 2] ?? Number.NaN);
			expect(ys[1 + row * 2]).toBe(contactY(row));
			expect(rowAt(contactY(row) - 3)).toBeCloseTo(row);
		}
	});

	test("has a time for every point, from 0 to 1", () => {
		const { times, xs, ys } = planDrop(MIXED);
		expect(times).toHaveLength(xs.length);
		expect(ys).toHaveLength(xs.length);
		expect(times[0]).toBe(0);
		expect(times.at(-1)).toBeCloseTo(1);
		expect(times).toEqual([...times].sort((a, b) => a - b));
	});

	test("stays on the board", () => {
		for (const path of [all(0), all(1)]) {
			const { xs, ys } = planDrop(path);
			expect(Math.min(...xs)).toBeGreaterThan(0);
			expect(Math.max(...xs)).toBeLessThan(BOARD_WIDTH);
			expect(Math.max(...ys)).toBeLessThan(BOARD_HEIGHT);
		}
	});
});

test("the slots are written short", () => {
	expect([16_900, 1050, 100, 20].map(slotText)).toEqual([
		"169",
		"10.5",
		"1",
		"0.2",
	]);
});
