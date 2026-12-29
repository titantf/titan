import { expect, test } from "bun:test";

import { initials } from "./top-contributors";

test("a player without a picture shows whole letters, never half of one", () => {
	expect(initials("poot man of war")).toBe("PM");
	expect(initials("Medic")).toBe("M");
	expect(initials("\u{1D4D0}lice \u{1D4D1}ob")).toBe("\u{1D4D0}\u{1D4D1}");
	expect(initials("\u{1F525}\u{1F525}")).toBe("\u{1F525}");
	expect(initials("")).toBe("?");
});
