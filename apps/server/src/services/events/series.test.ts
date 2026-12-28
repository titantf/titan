// Which date of a repeating event moves where (#4045). No database.
import { describe, expect, test } from "bun:test";

import { DAY_MS, HOUR_MS } from "./schedule";
import { matchDates } from "./series";

const WEEK = 7 * DAY_MS;
const START = Date.UTC(2027, 0, 8, 18);
const held = (...starts: number[]) =>
	starts.map((at, i) => ({ _id: `date ${i + 1}`, startAt: new Date(at) }));
const wanted = (...starts: number[]) =>
	starts.map((at) => ({
		endAt: new Date(at + HOUR_MS),
		startAt: new Date(at),
	}));
const weeks = (from: number, count: number) =>
	Array.from({ length: count }, (_, i) => from + i * WEEK);

interface Result {
	added: (number | undefined)[];
	gone: string[];
	kept: Record<string, number | undefined>;
}

/** The new start of each stored date, the ids that go, the starts that are new. */
function result(from: number[], to: number[], step = WEEK): Result {
	const { added, gone, kept } = matchDates(held(...from), wanted(...to), step);
	return {
		added: added.map((d) => d.startAt.getTime()),
		gone,
		kept: Object.fromEntries(kept.map((d) => [d._id, d.startAt.getTime()])),
	};
}

describe("matchDates", () => {
	test("a new hour moves every date", () => {
		const to = weeks(START + HOUR_MS, 3);
		expect(result(weeks(START, 3), to)).toEqual({
			added: [],
			gone: [],
			kept: { "date 1": to[0], "date 2": to[1], "date 3": to[2] },
		});
	});

	test("a later last day only adds, an earlier one only removes", () => {
		const [first, second, third] = weeks(START, 3);
		expect(result(weeks(START, 2), weeks(START, 3))).toEqual({
			added: [third],
			gone: [],
			kept: { "date 1": first, "date 2": second },
		});
		expect(result(weeks(START, 3), weeks(START, 2))).toEqual({
			added: [],
			gone: ["date 3"],
			kept: { "date 1": first, "date 2": second },
		});
	});

	test("a series that starts a week later keeps the dates it still has", () => {
		const [, second, third] = weeks(START, 3);
		expect(result(weeks(START, 3), weeks(START + WEEK, 3))).toEqual({
			added: [START + 3 * WEEK],
			gone: ["date 1"],
			kept: { "date 2": second, "date 3": third },
		});
	});

	test("with another rhythm only the same moments stay", () => {
		const days = Array.from({ length: 8 }, (_, i) => START + i * DAY_MS);
		const { added, gone, kept } = result(weeks(START, 3), days, 0);
		expect(added).toHaveLength(6);
		expect(gone).toEqual(["date 3"]);
		expect(Object.keys(kept)).toEqual(["date 1", "date 2"]);
	});
});
