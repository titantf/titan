import { expect, test } from "bun:test";

import { raidCover } from "./raid-cards";

test("a raid shows the picture of its game mode", () => {
	expect(raidCover("MvM x1000")).toBe("/servers/covers/mvm.webp");
	expect(raidCover("Machine Attacks")).toBe(
		"/servers/covers/machineattacks.webp"
	);
	expect(raidCover("Dodgeball")).toBe("/servers/covers/dodgeball.webp");
	expect(raidCover("Multi Mod")).toBe("/servers/covers/classic.webp");
});
