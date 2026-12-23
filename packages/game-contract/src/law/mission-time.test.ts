import { describe, expect, it } from "bun:test";

import { lawDurationMatches } from "./gate";
import { readLegacyLaw } from "./legacy-parser";

// titantf/titan#357: "complete a mission in under 20 minutes".
describe("mission time limit", () => {
	it("reads `maxduration;<seconds>` next to other tokens and a map", () => {
		const read = readLegacyLaw("alive,maxduration;1200", "mvm_decoy");
		expect(read.ok).toBe(true);
		expect(read.filter).toMatchObject({
			maps: { any: [{ match: "exact", pattern: "mvm_decoy" }] },
			maxDuration: 1200,
			self: { state: "alive" },
		});
	});

	it("can't read a limit that is not a whole number of seconds from 1", () => {
		for (const bad of [
			"maxduration",
			"maxduration;",
			"maxduration;0",
			"maxduration;-5",
			"maxduration;1.5",
			"maxduration;20m",
			"maxduration;1200!NOT",
			"maxduration!NOT;1200",
		]) {
			const read = readLegacyLaw(bad);
			expect(read.ok).toBe(false);
			expect(read.filter.maxDuration).toBeUndefined();
		}
	});

	it("matches a mission won within the limit, the last second included", () => {
		const filter = { maxDuration: 1200 };
		expect(lawDurationMatches(filter, "complete_mission", 1)).toBe(true);
		expect(lawDurationMatches(filter, "complete_mission", 1200)).toBe(true);
		expect(lawDurationMatches(filter, "complete_mission", 1201)).toBe(false);
	});

	it("never matches an event without a duration, or another code", () => {
		const filter = { maxDuration: 1200 };
		expect(lawDurationMatches(filter, "complete_mission", -1)).toBe(false);
		expect(lawDurationMatches(filter, "complete_mission", 0)).toBe(false);
		// A kill's `extra` is its kill type (1 = headshot), not seconds.
		expect(lawDurationMatches(filter, "kill", 1)).toBe(false);
	});

	it("leaves rules without a limit alone", () => {
		expect(lawDurationMatches({}, "complete_mission", -1)).toBe(true);
		expect(lawDurationMatches({}, "kill", 1)).toBe(true);
	});
});
