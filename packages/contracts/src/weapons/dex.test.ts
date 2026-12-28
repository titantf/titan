import { expect, test } from "bun:test";

import { weaponDexNumber, weaponPagePath, weaponSlug } from "./dex";

test("a weapon's address has no accents, spaces or marks", () => {
	expect(weaponSlug("Claidheamh Mòr")).toBe("claidheamh-mor");
	expect(weaponPagePath({ name: "Rocket Launcher" })).toBe(
		"/weapons/rocket-launcher"
	);
});

test("its number has three digits or more", () => {
	expect(weaponDexNumber(18)).toBe("#018");
	expect(weaponDexNumber(30_474)).toBe("#30474");
});
