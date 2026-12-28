/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	afterGone,
	campaignInView,
	deepestIn,
	drawnFirst,
	PLACE_KEY,
	placeIn,
	reservedHeight,
	steadyIndex,
} from "./campaign-follow";
import { campaignOf } from "./campaign-model";
import {
	sampleCategory,
	sampleReward,
	sampleSet,
	sampleStep,
} from "./campaign-test-data";

describe("the campaign in view (#1860)", () => {
	const far = { height: 900, left: 5000 };

	test("is the first one until the next reaches the top of the screen", () => {
		expect(campaignInView([400, 1200, 2000], far)).toBe(0);
		expect(campaignInView([-700, 101, 900], far)).toBe(0);
		expect(campaignInView([-701, 100, 899], far)).toBe(1);
	});

	test("is still the last one below the list", () => {
		expect(campaignInView([-2600, -1800, -1000], far)).toBe(2);
	});

	test("is the one that landed under a phone's bar and notch", () => {
		// The bar and a notch of 59 px: a campaign lands 131 px down.
		const phone = { height: 844, landsAt: 131, left: 5000 };
		expect(campaignInView([-700, 131, 900], phone)).toBe(1);
		expect(campaignInView([-700, 160, 900], phone)).toBe(0);
	});

	test("nothing listed gives the first place", () => {
		expect(campaignInView([], far)).toBe(0);
	});

	test("the last ones get their turn where the page ends", () => {
		// 300 px left to scroll, and the last campaign is 700 px down.
		const end = (left: number) =>
			campaignInView([-600 + left, 100 + left, 400 + left], {
				height: 900,
				left,
			});
		expect(end(900)).toBe(0);
		expect(end(0)).toBe(2);
		const seen = [900, 700, 500, 400, 300, 200, 100, 0].map(end);
		expect(seen).toEqual([...seen].sort((a, b) => a - b));
		expect(seen).toContain(1);
	});
});

describe("how deep in a campaign Back can land", () => {
	const far = { height: 1300, left: 5000 };

	test("anywhere it is still the one in view, on a tall screen too", () => {
		// A card of 842 px with 24 px under it, which lands 16 px down.
		const deepest = deepestIn(866, 16);
		const tops = (offset: number) => [16 - offset, 16 - offset + 866];
		expect(deepest).toBeGreaterThan(439);
		expect(campaignInView(tops(deepest), far)).toBe(0);
		expect(campaignInView(tops(deepest + 1), far)).toBe(1);
	});

	test("under a phone's bar too", () => {
		const phone = { height: 844, landsAt: 131, left: 5000 };
		const deepest = deepestIn(866, 131);
		const tops = (offset: number) => [131 - offset, 131 - offset + 866];
		expect(campaignInView(tops(deepest), phone)).toBe(0);
		expect(campaignInView(tops(deepest + 1), phone)).toBe(1);
	});

	test("below the list it is still the last one", () => {
		expect(deepestIn(null, 16)).toBe(Number.POSITIVE_INFINITY);
	});
});

describe("what stays still while campaigns are drawn", () => {
	const row = (bottom: number, blank = false) => ({ blank, bottom });

	test("the first campaign still on screen", () => {
		expect(steadyIndex([row(-20), row(40), row(900)], 900)).toBe(1);
	});

	test("not the end of one that gets its steps now", () => {
		expect(steadyIndex([row(-20), row(300, true), row(900)], 900)).toBe(2);
		expect(steadyIndex([row(-20), row(600, true), row(900)], 900)).toBe(1);
	});

	test("what follows the list, once the whole list is over the screen", () => {
		expect(steadyIndex([row(-900), row(120, true)], 900)).toBe(-1);
	});
});

test("a link draws its campaign and the next, and the top of the page", () => {
	const ids = ["a", "b", "c", "d", "e"];
	expect(drawnFirst(ids, null)).toEqual(["a", "b"]);
	expect(drawnFirst(ids, "d")).toEqual(["a", "b", "d", "e"]);
	expect(drawnFirst(ids, "e")).toEqual(["a", "b", "e"]);
	expect(drawnFirst(ids, "gone")).toEqual(["a", "b"]);
	expect(drawnFirst([], null)).toEqual([]);
});

test("a campaign that leaves the list makes room for the one after it", () => {
	expect(afterGone(["a", "b", "c"], ["a", "c"], "b")).toBe("c");
	expect(afterGone(["a", "b", "c", "d"], ["a", "d"], "b")).toBe("d");
	expect(afterGone(["a", "b", "c"], ["a", "b"], "c")).toBe("b");
	expect(afterGone(["a"], [], "a")).toBeNull();
});

test("a longer campaign keeps more room, a folded one not for every step", () => {
	const height = (steps: number, rewards = [sampleReward("Key")]) => {
		const set = sampleSet("s", {
			challenges: Array.from({ length: steps }, (_, i) => sampleStep(`${i}`)),
			rewards,
		});
		return reservedHeight(campaignOf(sampleCategory("c", [set]), set, "live"));
	};
	expect(height(4)).toBeGreaterThan(height(2));
	expect(height(4)).toBeGreaterThan(height(4, []));
	expect(height(60)).toBe(height(40));
});

test("a history entry gives back its own campaign's place only", () => {
	const state = { [PLACE_KEY]: { id: "a", offset: 420 } };
	expect(placeIn(state, "a")).toBe(420);
	expect(placeIn(state, "b")).toBe(0);
	expect(placeIn(null, "a")).toBe(0);
	expect(placeIn({ [PLACE_KEY]: { id: "a", offset: "x" } }, "a")).toBe(0);
});
