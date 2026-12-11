/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	countdownState,
	landingTurn,
	SHADES,
	shadeAt,
	sliceTitle,
} from "./jackpot-lib";
import type { JackpotParticipant } from "./types";

describe("countdownState", () => {
	const target = "2026-01-01T00:30:00.000Z";
	const at = (iso: string) => new Date(iso).getTime();

	test("renders a fixed placeholder before mount so SSR and hydration match", () => {
		// Two renders at different instants (server, then client) must agree.
		expect(countdownState(target, null)).toEqual(countdownState(target, null));
		expect(countdownState(target, null).done).toBe(false);
	});

	test("m:ss once the clock runs", () => {
		expect(countdownState(target, at("2026-01-01T00:27:55.400Z"))).toEqual({
			done: false,
			label: "2:04",
		});
	});

	test("done at and after the deadline", () => {
		expect(countdownState(target, at(target)).done).toBe(true);
		expect(countdownState(target, at("2026-01-01T00:31:00Z"))).toEqual({
			done: true,
			label: "0:00",
		});
	});
});

describe("sliceTitle", () => {
	test("is a single string (one text node inside the SVG <title>)", () => {
		const p = {
			chance: 12.345,
			deposit: 12_345,
			player: { name: "Zepheniah" },
		} as unknown as JackpotParticipant;
		expect(sliceTitle(p)).toBe("Zepheniah: $123.45 (12.35%)");
	});

	test("falls back to 'Player' for unknown participants", () => {
		const p = {
			chance: 50,
			deposit: 100,
			player: null,
		} as unknown as JackpotParticipant;
		expect(sliceTitle(p)).toBe("Player: $1.00 (50.00%)");
	});
});

describe("shadeAt", () => {
	test("cycles through the donut shades so rows match their slices", () => {
		expect(shadeAt(0)).toBe(SHADES[0]);
		expect(shadeAt(SHADES.length + 2)).toBe(SHADES[2]);
	});
});

describe("landingTurn", () => {
	const entry = (userId: string, deposit: number) =>
		({ deposit, player: { userId } }) as JackpotParticipant;
	const pot = [entry("a", 100), entry("b", 300), entry("c", 600)];
	/** Where the pointer rests on the wheel after the turn, in degrees from the top. */
	const restsAt = (turn: number) => (360 - (turn % 360)) % 360;

	test("stops inside the winner's slice, for every round", () => {
		for (let round = 1; round <= 200; round += 1) {
			// b holds 36 to 144 degrees, c 144 to 360.
			const b = restsAt(landingTurn(pot, "b", round) ?? Number.NaN);
			expect(b).toBeGreaterThan(36);
			expect(b).toBeLessThan(144);
			const c = restsAt(landingTurn(pot, "c", round) ?? Number.NaN);
			expect(c).toBeGreaterThan(144);
			expect(c).toBeLessThan(360);
		}
	});

	test("turns several times first, and the same way for every viewer", () => {
		expect(landingTurn(pot, "a", 7)).toBeGreaterThan(360 * 5);
		expect(landingTurn(pot, "a", 7)).toBe(landingTurn(pot, "a", 7));
	});

	test("null when the winner has no slice or the pot is empty", () => {
		expect(landingTurn(pot, "z", 1)).toBeNull();
		expect(landingTurn(pot, undefined, 1)).toBeNull();
		expect(landingTurn([], "a", 1)).toBeNull();
	});
});
