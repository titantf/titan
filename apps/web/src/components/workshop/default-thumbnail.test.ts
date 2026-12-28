import { describe, expect, test } from "bun:test";

import { initialsOf, seedOf } from "./default-thumbnail";

describe("initialsOf", () => {
	test("two words give their first letters", () => {
		expect(initialsOf("Fire Ball")).toBe("FB");
	});
	test("one word gives its first two letters", () => {
		expect(initialsOf("Fire")).toBe("FI");
	});
	test("skips marks and handles other scripts", () => {
		expect(initialsOf("[Pro] sniper")).toBe("PS");
		expect(initialsOf("火球")).toBe("火球");
	});
	test("reads the name after its kind", () => {
		expect(initialsOf("Name Tag: The Larper")).toBe("TL");
		expect(initialsOf("Consumable : Contract Refresher")).toBe("CR");
		expect(initialsOf("Name Tag: ✘")).toBe("NT");
	});
	test("nothing to take gives T", () => {
		expect(initialsOf("!!!")).toBe("T");
		expect(initialsOf("")).toBe("T");
	});
});

describe("seedOf", () => {
	test("is stable and tells titles apart", () => {
		expect(seedOf("Fire")).toBe(seedOf("Fire"));
		expect(seedOf("Fire")).not.toBe(seedOf("Ice"));
	});
});
