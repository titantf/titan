/// <reference types="bun" />
import { expect, test } from "bun:test";

import { isPeriodFilter } from "./use-period-text";

test("a month typed key by key filters only once it is whole (#6201)", () => {
	const typed = [..."2026-12"].map((_, i) => "2026-12".slice(0, i + 1));
	expect(typed.filter(isPeriodFilter)).toEqual(["2026-12"]);
});

test("an emptied box takes the filter off, a wrong month does nothing", () => {
	expect(isPeriodFilter("")).toBe(true);
	expect(isPeriodFilter("2026-13")).toBe(false);
	expect(isPeriodFilter("12/2026")).toBe(false);
});
