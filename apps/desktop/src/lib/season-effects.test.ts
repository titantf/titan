/// <reference types="bun" />
import { afterEach, expect, setSystemTime, test } from "bun:test";

import { snapshot } from "./season-effects";

/** What the title bar follows, a minute before and at midnight of a local day. */
function around(year: number, month: number, day: number): [string, string] {
	setSystemTime(new Date(year, month - 1, day - 1, 23, 59));
	const before = snapshot();
	setSystemTime(new Date(year, month - 1, day, 0, 0));
	return [before, snapshot()];
}

afterEach(() => {
	setSystemTime();
});

test("a launcher left open changes the season at midnight", () => {
	const [snow, newYear] = around(2026, 12, 31);
	expect(snow).toEndWith(":christmas");
	expect(newYear).toEndWith(":new_year");

	const [last, none] = around(2027, 1, 3);
	expect(last).toEndWith(":new_year");
	expect(none).toEndWith(":");
});

test("midnight inside a season changes nothing", () => {
	const [before, after] = around(2027, 1, 1);
	expect(after).toBe(before);
});
