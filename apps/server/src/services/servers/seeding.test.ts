import { describe, expect, test } from "bun:test";

import { isSeedingAlertState } from "../push/alerts";
import { isSeeding } from "./format";

describe("seeding", () => {
	test("the bonus stops at 3 players on MvM maps, at 5 on others", () => {
		expect(isSeeding("mvm_coaltown", 2, [])).toBe(true);
		expect(isSeeding("mvm_coaltown", 3, [])).toBe(false);
		expect(isSeeding("pl_badwater", 4, [])).toBe(true);
		expect(isSeeding("pl_badwater", 5, [])).toBe(false);
	});

	test("Attack on Teufort: a normal map on an MvM server counts as MvM (#3730)", () => {
		expect(isSeeding("pl_upward", 2, ["mvm"])).toBe(true);
		expect(isSeeding("pl_upward", 3, ["mvm"])).toBe(false);
	});

	test("one player waiting on an MvM server is worth an alert, on any map", () => {
		const waiting = { locked: false, map: "pl_upward", players: 1 };
		expect(isSeedingAlertState(waiting, ["mvm"])).toBe(true);
		expect(isSeedingAlertState(waiting, [])).toBe(false);
	});
});
