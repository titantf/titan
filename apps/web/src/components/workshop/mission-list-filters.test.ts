/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { MISSION_LENGTHS } from "@hype/contracts/workshop";

import {
	LENGTH_OPTIONS,
	missionFilterLabel,
	showsFiltersOf,
	toggled,
} from "./mission-list-filters";

describe("the mission filters of the Workshop list", () => {
	test("a click adds a value and a second click takes it away", () => {
		expect(toggled(["normal"], "expert", false)).toEqual(["normal", "expert"]);
		expect(toggled(["normal", "expert"], "normal", false)).toEqual(["expert"]);
	});

	test("rafmod holds one value: the other answer replaces it", () => {
		expect(toggled([], "yes", true)).toEqual(["yes"]);
		expect(toggled(["yes"], "no", true)).toEqual(["no"]);
		expect(toggled(["no"], "no", true)).toEqual([]);
	});

	test("the pills say what was picked", () => {
		expect(missionFilterLabel("tiers", "advanced")).toBe("Advanced missions");
		expect(missionFilterLabel("waves", "short")).toBe("1 to 3 waves");
		expect(missionFilterLabel("rafmod", "yes")).toBe("Needs rafmod");
		expect(missionFilterLabel("missionMaps", "mvm_decoy")).toBe("mvm_decoy");
		expect(missionFilterLabel("statuses", "pending")).toBeUndefined();
	});

	test("the wave labels are the lengths the API filters by", () => {
		for (const { label, value } of LENGTH_OPTIONS) {
			const { max, min } = MISSION_LENGTHS[value];
			expect(label).toContain(String(min));
			expect(label).toContain(max === null ? "or more" : String(max));
		}
	});

	test("a type's own filters go when only other types are picked", () => {
		expect(showsFiltersOf([], "Mission")).toBe(true);
		expect(showsFiltersOf(["Map", "Mission"], "Mission")).toBe(true);
		expect(showsFiltersOf(["Map"], "Mission")).toBe(false);
	});
});
