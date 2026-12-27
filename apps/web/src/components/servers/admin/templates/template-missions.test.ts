import { describe, expect, test } from "bun:test";

import { missionPoolChange } from "./template-missions";

const pools = [
	{ forAll: true, id: "a", serverIds: ["s1"], templateIds: ["t1", "t2"] },
	{ forAll: false, id: "b", serverIds: [], templateIds: ["t3"] },
];

describe("missionPoolChange", () => {
	test("another pool: keeps its places and adds the template", () => {
		expect(missionPoolChange(pools, "t1", "b")).toEqual({
			places: {
				forAll: false,
				serverIds: [],
				templateIds: ["t3", "t1"],
				was: { forAll: false, serverIds: [], templateIds: ["t3"] },
			},
			poolId: "b",
		});
	});

	test("no pool: takes the template off the one it has", () => {
		expect(missionPoolChange(pools, "t1", null)).toEqual({
			places: {
				forAll: true,
				serverIds: ["s1"],
				templateIds: ["t2"],
				was: { forAll: true, serverIds: ["s1"], templateIds: ["t1", "t2"] },
			},
			poolId: "a",
		});
	});

	test("nothing to save for the pool it has, or none", () => {
		expect(missionPoolChange(pools, "t1", "a")).toBeNull();
		expect(missionPoolChange(pools, "t9", null)).toBeNull();
		expect(missionPoolChange(pools, "t9", "gone")).toBeNull();
	});
});
