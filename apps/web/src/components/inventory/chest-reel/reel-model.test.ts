import { describe, expect, test } from "bun:test";

import {
	bestPull,
	buildStrip,
	jitterOf,
	landingOffset,
	qualityRank,
	REEL_DURATION_MS,
	REEL_EASING,
	REEL_GAP,
	REEL_LAND_INDEX,
	REEL_TILE,
	tickTimes,
} from "./reel-model";

const item = (itemId: string, quality = "Rare") => ({
	image: "",
	itemId,
	name: `Item ${itemId}`,
	quality,
});

describe("the strip", () => {
	const fillers = [item("a"), item("b"), item("c")];
	const won = item("won", "Epic");

	test("puts the won item at the landing position, once", () => {
		const strip = buildStrip(fillers, won);
		expect(strip[REEL_LAND_INDEX]).toMatchObject({ item: won, won: true });
		expect(strip.filter((tile) => tile.won)).toHaveLength(1);
		// Tiles after it, so the right edge is never empty.
		expect(strip.length).toBeGreaterThan(REEL_LAND_INDEX + 3);
	});

	test("repeats a small pool and keeps every key unique", () => {
		const strip = buildStrip(fillers, won);
		expect(new Set(strip.map((tile) => tile.key)).size).toBe(strip.length);
		expect(strip[0]?.item.itemId).toBe("a");
		expect(strip[3]?.item.itemId).toBe("a");
	});

	test("without fillers the won item stands alone", () => {
		expect(buildStrip([], won)).toEqual([{ item: won, key: "won", won: true }]);
	});
});

describe("where it stops", () => {
	const base = {
		gap: REEL_GAP,
		landIndex: REEL_LAND_INDEX,
		tile: REEL_TILE.lg,
		viewport: 640,
	};
	const tileStart = REEL_LAND_INDEX * (REEL_TILE.lg + REEL_GAP);

	test("the marker ends inside the won tile for every jitter", () => {
		for (const jitter of [-1, -0.5, 0, 0.5, 1, 5, -5]) {
			const marker = landingOffset({ ...base, jitter }) + base.viewport / 2;
			expect(marker).toBeGreaterThan(tileStart + 4);
			expect(marker).toBeLessThan(tileStart + REEL_TILE.lg - 4);
		}
	});

	test("no jitter stops on the middle of the tile", () => {
		expect(landingOffset({ ...base, jitter: 0 }) + base.viewport / 2).toBe(
			tileStart + REEL_TILE.lg / 2
		);
	});

	test("jitter is stable per id, differs between ids and stays in range", () => {
		expect(jitterOf("65f0c2a1")).toBe(jitterOf("65f0c2a1"));
		expect(jitterOf("65f0c2a1")).not.toBe(jitterOf("65f0c2a2"));
		for (const id of ["", "a", "65f0c2a1", "ffffffffffffffffffffffff"]) {
			expect(Math.abs(jitterOf(id))).toBeLessThanOrEqual(1);
		}
	});
});

describe("the ticks", () => {
	const ticksOf = (tile: number, viewport: number) =>
		tickTimes({
			gap: REEL_GAP,
			offset: landingOffset({
				gap: REEL_GAP,
				jitter: 0,
				landIndex: REEL_LAND_INDEX,
				tile,
				viewport,
			}),
			tile,
			viewport,
		});

	test("the roll keeps its curve", () => {
		expect(REEL_EASING).toBe("cubic-bezier(0.1, 0.72, 0.1, 1)");
	});

	test("tick through the roll, each apart from the last, and stop before it ends", () => {
		for (const times of [
			ticksOf(REEL_TILE.sm, 340),
			ticksOf(REEL_TILE.lg, 640),
		]) {
			expect(times.length).toBeGreaterThan(8);
			expect(times.length).toBeLessThan(REEL_LAND_INDEX);
			for (const [index, at] of times.entries()) {
				expect(at).toBeGreaterThan(0);
				expect(at).toBeLessThan(REEL_DURATION_MS);
				expect(at - (times[index - 1] ?? -60)).toBeGreaterThanOrEqual(60);
			}
		}
	});

	test("the reel slows down: the last ticks are the furthest apart", () => {
		const times = ticksOf(REEL_TILE.lg, 640);
		const gaps = times.slice(1).map((at, index) => at - (times[index] ?? 0));
		expect(gaps.at(-1)).toBe(Math.max(...gaps));
		expect(gaps.at(-1)).toBeGreaterThan(300);
	});

	test("a reel that does not move does not tick", () => {
		expect(tickTimes({ gap: 8, offset: 0, tile: 88, viewport: 340 })).toEqual(
			[]
		);
	});
});

describe("the best pull of several", () => {
	const pull = (quality: string, upgraded = false) => ({
		item: { quality },
		upgraded,
	});

	test("rarity order comes from the item qualities", () => {
		expect(qualityRank("Legendary")).toBeGreaterThan(qualityRank("Rare"));
		expect(qualityRank("mythic")).toBeGreaterThan(qualityRank("Legendary"));
		expect(qualityRank("Nonsense")).toBe(-1);
	});

	test("the rarest wins; among equals an upgraded one, then the first", () => {
		const epic = pull("Epic");
		const upgraded = pull("Epic", true);
		expect(bestPull([pull("Common"), epic, pull("Rare")])).toBe(epic);
		expect(bestPull([epic, upgraded])).toBe(upgraded);
		const unusual = { ...pull("Epic"), unusual: { id: 13, name: "x" } };
		expect(bestPull([upgraded, unusual])).toBe(unusual);
		const first = pull("Rare");
		expect(bestPull([first, pull("Rare")])).toBe(first);
		expect(bestPull([])).toBeUndefined();
	});
});
