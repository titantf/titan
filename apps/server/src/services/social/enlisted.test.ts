// Which Titan a profile enlisted on (the legacy medal on the profile).
//   cd apps/server && bun test src/services/social/enlisted.test.ts
import { describe, expect, test } from "bun:test";

import { enlisted } from "./profiles";

describe("enlisted", () => {
	const joined = new Date("2021-03-03T10:00:00.000Z");

	test("imported from Titan 2 with a join date: 2nd Gen", () => {
		expect(enlisted(joined, 4242)).toEqual({
			at: "2021-03-03T10:00:00.000Z",
			generation: 2,
		});
		expect(enlisted(joined, "abc")).toEqual({
			at: "2021-03-03T10:00:00.000Z",
			generation: 2,
		});
	});

	test("imported with joined = 0 (inherited from Titan 1): 1st Gen", () => {
		expect(enlisted(new Date(0), 17)).toEqual({ at: null, generation: 1 });
		expect(enlisted(null, 17)).toEqual({ at: null, generation: 1 });
	});

	test("made on this site (no legacyId): 3rd Gen, with its join date", () => {
		expect(enlisted(joined, undefined)).toEqual({
			at: "2021-03-03T10:00:00.000Z",
			generation: 3,
		});
		expect(enlisted(null, null)).toEqual({ at: null, generation: 3 });
	});
});
