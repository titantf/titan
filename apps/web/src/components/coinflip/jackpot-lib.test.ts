/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	countdownState,
	drawOf,
	drawStrip,
	SHADES,
	shadeAt,
	sliceTitle,
} from "./jackpot-lib";
import type { JackpotParticipant, JackpotResult } from "./types";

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
			coins: 12_345,
			deposit: 0,
			player: { name: "Zepheniah" },
		} as unknown as JackpotParticipant;
		expect(sliceTitle(p)).toBe("Zepheniah: 12,345 Lucky Coins (12.35%)");
	});

	test("a round from when items were played shows their value", () => {
		const p = {
			chance: 12.345,
			coins: 0,
			deposit: 12_345,
			player: { name: "Zepheniah" },
		} as unknown as JackpotParticipant;
		expect(sliceTitle(p)).toBe("Zepheniah: $123.45 (12.35%)");
	});

	test("falls back to 'Player' for unknown participants", () => {
		const p = {
			chance: 50,
			coins: 1,
			deposit: 0,
			player: null,
		} as unknown as JackpotParticipant;
		expect(sliceTitle(p)).toBe("Player: 1 Lucky Coin (50.00%)");
	});
});

describe("shadeAt", () => {
	test("cycles through the donut shades so rows match their slices", () => {
		expect(shadeAt(0)).toBe(SHADES[0]);
		expect(shadeAt(SHADES.length + 2)).toBe(SHADES[2]);
	});
});

describe("drawStrip", () => {
	const entry = (userId: string, coins: number) =>
		({ coins, deposit: 0, player: { userId } }) as JackpotParticipant;
	const pot = [entry("a", 100), entry("b", 300), entry("c", 600)];
	const strip = (winner: string | undefined, round = 1) => {
		const made = drawStrip(pot, winner, round);
		if (!made) {
			throw new Error("no strip");
		}
		return made;
	};

	test("a slot is as wide as the player's chance", () => {
		const { lapPx, slots } = strip("b");
		expect(slots.map((s) => Math.round((s.widthPx / lapPx) * 100))).toEqual([
			10, 30, 60,
		]);
	});

	test("a round of items is drawn by their value", () => {
		const items = [1, 3].map(
			(deposit) =>
				({ coins: 0, deposit, player: { userId: "a" } }) as JackpotParticipant
		);
		const made = drawStrip(items, undefined, 1);
		expect(
			made?.slots.map((s) => Math.round((s.widthPx / made.lapPx) * 100))
		).toEqual([25, 75]);
	});

	test("stops inside the winner's slot, for every round", () => {
		for (let round = 1; round <= 200; round += 1) {
			const { lapPx, stopPx } = strip("b", round);
			const at = ((stopPx ?? Number.NaN) % lapPx) / lapPx;
			expect(at).toBeGreaterThan(0.1);
			expect(at).toBeLessThan(0.4);
			const last = strip("c", round);
			const end = ((last.stopPx ?? Number.NaN) % last.lapPx) / last.lapPx;
			expect(end).toBeGreaterThan(0.4);
			expect(end).toBeLessThan(1);
		}
	});

	test("slides past the whole pot several times, the same for every viewer", () => {
		const { lapPx, laps, stopPx } = strip("a", 7);
		expect(stopPx).toBeGreaterThan(lapPx * 5);
		// The strip goes on for a whole pot after the stop.
		expect(stopPx).toBeLessThan(lapPx * (laps - 1));
		expect(strip("a", 7)).toEqual(strip("a", 7));
	});

	test("every player in a big pot still gets a slot", () => {
		const crowd = Array.from({ length: 60 }, (_, i) => entry(`p${i}`, 100));
		const made = drawStrip(crowd, "p59", 3);
		expect(made?.slots).toHaveLength(60);
		expect(made?.slots[0]?.widthPx).toBeCloseTo(56);
		expect(made?.stopPx).not.toBeNull();
	});

	test("no stop without a winner on it, no strip for an empty pot", () => {
		expect(strip("z").stopPx).toBeNull();
		expect(strip(undefined).stopPx).toBeNull();
		expect(drawStrip([], "a", 1)).toBeNull();
	});
});

describe("drawOf", () => {
	const two = [{}, {}] as unknown as JackpotParticipant[];
	const won = {
		ended: true,
		message: "Scout has won.",
		round: 15,
	} as unknown as JackpotResult;

	test("keeps the pot on screen until the winner is known", () => {
		expect(drawOf({ participants: two, round: 15 }, undefined)).toEqual({
			participants: two,
			result: null,
			round: 15,
		});
		expect(drawOf({ participants: two, round: 15 }, won)?.result).toBe(won);
	});

	test("shows nothing where nobody won", () => {
		const undrawn = { ...won, ended: false, message: null };
		expect(drawOf(null, undefined)).toBeNull();
		expect(drawOf({ participants: two, round: 15 }, undrawn)).toBeNull();
		expect(
			drawOf({ participants: two.slice(1), round: 15 }, undefined)
		).toBeNull();
	});
});
