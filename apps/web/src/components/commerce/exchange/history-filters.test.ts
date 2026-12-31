/// <reference types="bun" />
// A date typed into the ledger's From and To: the filter waits for the whole
// year (#5857).
import { expect, test } from "bun:test";

import { dayTyped, toIso } from "./history-filters";

test("a year that is still being typed is no filter yet", () => {
	for (const year of ["0002", "0020", "0202"]) {
		expect(dayTyped(`${year}-12-31`, "start")).toBeNull();
	}
	expect(dayTyped("2026-12-31", "start")).toBe(toIso("2026-12-31", "start"));
	expect(dayTyped("2026-12-31", "end")).toBe(toIso("2026-12-31", "end"));
});

test("an emptied field clears its filter", () => {
	expect(dayTyped("", "start")).toBe("");
});
