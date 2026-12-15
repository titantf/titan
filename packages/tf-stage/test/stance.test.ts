import { describe, expect, test } from "bun:test";

import { stanceFor } from "../src/stance";

const stances = {
	melee: { bip_head: [0, 0, 0, 1] },
	primary: { bip_head: [0, 0, 0.1, 0.99] },
};

describe("stanceFor", () => {
	test("answers the slot's own stand pose", () => {
		expect(stanceFor(stances, "melee")).toBe(stances.melee);
	});

	test("never stands in another slot's pose for a slot it lacks", () => {
		expect(stanceFor(stances, "secondary")).toBeUndefined();
		expect(stanceFor(stances, undefined)).toBeUndefined();
		expect(stanceFor(stances, "toString")).toBeUndefined();
	});
});
