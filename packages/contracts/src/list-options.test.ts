import { describe, expect, test } from "bun:test";
import type { ListOption } from "./list-options";
import {
	byText,
	byValue,
	pickFilter,
	pickOption,
	pickOptions,
	sortRows,
} from "./list-options";

const SORTS: ListOption<"newest" | "oldest" | "name">[] = [
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
	{ label: "Name", value: "name" },
];

describe("pickOption", () => {
	test("keeps a known value", () => {
		expect(pickOption("name", SORTS, "newest")).toBe("name");
	});
	test("falls back for unknown, empty or missing values", () => {
		expect(pickOption("price", SORTS, "newest")).toBe("newest");
		expect(pickOption("", SORTS, "newest")).toBe("newest");
		expect(pickOption(null, SORTS, "oldest")).toBe("oldest");
		expect(pickOption(undefined, SORTS, "oldest")).toBe("oldest");
	});
});

describe("pickFilter", () => {
	test("a known value, else no filter", () => {
		expect(pickFilter("oldest", SORTS)).toBe("oldest");
		expect(pickFilter("price", SORTS)).toBeUndefined();
		expect(pickFilter(undefined, SORTS)).toBeUndefined();
	});
});

describe("pickOptions", () => {
	test("keeps known values in option order without repeats", () => {
		expect(pickOptions("name,newest,name", SORTS)).toEqual(["newest", "name"]);
	});
	test("drops unknown values and spaces", () => {
		expect(pickOptions(" oldest , bogus", SORTS)).toEqual(["oldest"]);
	});
	test("empty for nothing", () => {
		expect(pickOptions(null, SORTS)).toEqual([]);
		expect(pickOptions("", SORTS)).toEqual([]);
	});
});

interface Row {
	at: Date | null;
	name: string;
	score?: number;
}
const rows: Row[] = [
	{ at: new Date("2026-01-02"), name: "map 10", score: 5 },
	{ at: null, name: "Map 2", score: 9 },
	{ at: new Date("2026-03-01"), name: "Élan" },
	{ at: new Date("2026-02-01"), name: "alpha", score: 5 },
];

describe("sortRows", () => {
	const comparators = {
		name: byText<Row>((r) => r.name),
		newest: byValue<Row>((r) => r.at),
		oldest: byValue<Row>((r) => r.at, true),
		score: byValue<Row>((r) => r.score),
	};
	test("text in natural order, ignoring case and accents", () => {
		expect(sortRows(rows, "name", comparators).map((r) => r.name)).toEqual([
			"alpha",
			"Élan",
			"Map 2",
			"map 10",
		]);
	});
	test("dates newest or oldest first, missing values last both ways", () => {
		expect(sortRows(rows, "newest", comparators).map((r) => r.name)).toEqual([
			"Élan",
			"alpha",
			"map 10",
			"Map 2",
		]);
		expect(sortRows(rows, "oldest", comparators).map((r) => r.name)).toEqual([
			"map 10",
			"alpha",
			"Élan",
			"Map 2",
		]);
	});
	test("ties keep the loaded order", () => {
		expect(sortRows(rows, "score", comparators).map((r) => r.name)).toEqual([
			"Map 2",
			"map 10",
			"alpha",
			"Élan",
		]);
	});
	test("does not change the input", () => {
		const copy = [...rows];
		sortRows(rows, "name", comparators);
		expect(rows).toEqual(copy);
	});
});
