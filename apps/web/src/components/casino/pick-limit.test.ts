import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import {
	addAll,
	CONTRIBUTION,
	copiesOf,
	itemsLine,
	picksAfterRefusal,
	stillThere,
	togglePick,
} from "./pick-limit";

const rows = (n: number, from = 0) =>
	Array.from({ length: n }, (_, i) => ({ id: `i${from + i}` }));

describe("addAll", () => {
	test("adds every found item that is not picked yet, in order", () => {
		expect(addAll(rows(1, 1), rows(3)).map((i) => i.id)).toEqual([
			"i1",
			"i0",
			"i2",
		]);
	});

	test("stops at the limit", () => {
		const out = addAll(rows(1190), rows(1300), 1200);
		expect(out).toHaveLength(1200);
		expect(new Set(out.map((i) => i.id)).size).toBe(1200);
	});

	test("5,000 items fit in a giveaway at once, the next one does not", () => {
		expect(addAll([], rows(5000), 5000)).toHaveLength(5000);
		expect(addAll(rows(5000), rows(1, 5000), 5000)).toHaveLength(5000);
	});
});

describe("togglePick", () => {
	test("adds up to the limit, takes out at any time", () => {
		const full = togglePick(rows(199), { id: "i199" }, 200);
		expect(full).toHaveLength(200);
		expect(togglePick(full, { id: "over" }, 200)).toEqual(full);
		expect(togglePick(full, { id: "i0" }, 200)).toHaveLength(199);
	});
});

describe("stillThere", () => {
	test("drops a pick that left the list, keeps the order of the others", () => {
		const picked = [{ id: "i2" }, { id: "i1" }, { id: "i0" }];
		const left = rows(3).filter((i) => i.id !== "i1");
		expect(stillThere(picked, left).map((i) => i.id)).toEqual(["i2", "i0"]);
		expect(stillThere(picked, [])).toEqual([]);
	});
});

describe("copiesOf", () => {
	test("one item per copy, with the copy's id", () => {
		const hat = { id: "a1", name: "Hat" };
		expect(copiesOf([{ ids: ["a1", "a2"], item: hat }])).toEqual([
			{ id: "a1", name: "Hat" },
			{ id: "a2", name: "Hat" },
		]);
	});

	test("each copy keeps its own number", () => {
		const hat: { id: string; name: string; serial: number | null } = {
			id: "a1",
			name: "Hat",
			serial: 7,
		};
		expect(
			copiesOf([{ ids: ["a1", "a2"], item: hat, serials: [7, null] }])
		).toEqual([
			{ id: "a1", name: "Hat", serial: 7 },
			{ id: "a2", name: "Hat", serial: null },
		]);
	});
});

describe("itemsLine", () => {
	test("names the count and the limit", () => {
		expect(itemsLine(1200, 5000)).toBe("1,200 of up to 5,000 items");
		expect(itemsLine(0, 5000)).toBe("0 of up to 5,000 items");
	});

	test("says what to remove above the limit", () => {
		expect(itemsLine(5025, 5000)).toBe(
			"A giveaway can hold at most 5,000 items. Remove 25 to create it."
		);
	});

	test("a lottery contribution: exactly at its limit, and one over", () => {
		expect(itemsLine(200, 200, CONTRIBUTION)).toBe("200 of up to 200 items");
		expect(itemsLine(201, 200, CONTRIBUTION)).toBe(
			"A contribution can hold at most 200 items. Remove 1 to send it."
		);
	});

	test("without a known limit, just the count", () => {
		expect(itemsLine(1, undefined)).toBe("1 item");
		expect(itemsLine(2, undefined)).toBe("2 items");
	});
});

describe("picksAfterRefusal", () => {
	test("starts again when an item is gone: no list shows it to take it out", () => {
		const gone = new ApiError(409, "ITEM_UNAVAILABLE", "No longer available");
		expect(picksAfterRefusal(rows(3), gone)).toEqual([]);
	});

	test("keeps the pick for the next try after any other error", () => {
		const picked = rows(3);
		for (const error of [
			new TypeError("Failed to fetch"),
			new ApiError(409, "LOTTERY_ENDED", "This lottery has ended."),
		]) {
			expect(picksAfterRefusal(picked, error)).toBe(picked);
		}
	});
});
