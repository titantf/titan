import { describe, expect, test } from "bun:test";

import type { BrowserResponse } from "@/components/servers/types";
import { knownTotals, noLiveText } from "./live-servers";

const list = (statusKnown?: boolean): BrowserResponse => ({
	countries: {},
	dailyRaid: null,
	region: "",
	regions: [],
	revision: 0,
	sections: [],
	servers: [],
	statusKnown,
	updatedAt: "2026-12-16T00:00:00.000Z",
});

describe("noLiveText", () => {
	test("a list that failed to load is not called an empty one", () => {
		expect(noLiveText(null)).toContain("did not load");
		expect(noLiveText(list(false))).toContain("not updating");
		expect(noLiveText(list(true))).toBe("No server is up right now.");
	});
});

describe("knownTotals", () => {
	test("no made-up 0 while the count is not known", () => {
		expect(knownTotals(null)).toBeNull();
		expect(knownTotals(list(false))).toBeNull();
	});

	test("a list with nobody on says 0", () => {
		expect(knownTotals(list(true))).toEqual({ players: 0, servers: 0 });
		expect(knownTotals(list())).toEqual({ players: 0, servers: 0 });
	});
});
