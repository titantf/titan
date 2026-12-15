/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	DEFAULT_LOOK,
	depthFromAccount,
	lookAttributes,
	parseLook,
	serializeLook,
} from "./accent";
import { MODES, modeFromAccount, modeOf, settle } from "./mode";

describe("appearance modes", () => {
	test("each mode reads back as itself", () => {
		for (const mode of MODES) {
			const theme = mode.theme === "system" ? undefined : mode.theme;
			expect(modeOf(theme, mode.depth)).toBe(mode.id);
			expect(modeFromAccount(mode.dark)).toBe(mode);
		}
	});

	test("Classic Titan is the dark theme on the classic depth, account 4", () => {
		expect(modeOf("dark", "classic")).toBe("classic");
		expect(modeOf("system", "classic")).toBe("system");
		expect(modeOf("light", "classic")).toBe("light");
		expect(depthFromAccount(4)).toBe("classic");
		expect(modeFromAccount(9)).toBeNull();
	});

	test("the classic depth survives the look cookie", () => {
		const look = { ...DEFAULT_LOOK, depth: "classic" as const };
		expect(parseLook(serializeLook(look)).depth).toBe("classic");
		expect(lookAttributes(look)["data-depth"]).toBe("classic");
		expect(parseLook("depth=nope").depth).toBe("black");
	});

	test("tiles take the mode's own depth", () => {
		expect(settle("dark", "black")).toEqual({
			dark: 1,
			depth: "dim",
			theme: "dark",
		});
		expect(settle("lightsout", "classic")).toEqual({
			dark: 3,
			depth: "black",
			theme: "dark",
		});
	});

	test("menus keep the dark depth, bar entering or leaving Classic Titan", () => {
		expect(settle("dark", "black", true)).toEqual({
			dark: 3,
			depth: "black",
			theme: "dark",
		});
		expect(settle("dark", "classic", true)).toEqual({
			dark: 1,
			depth: "dim",
			theme: "dark",
		});
		expect(settle("system", "classic", true)).toEqual({
			dark: 0,
			depth: "black",
			theme: "system",
		});
		expect(settle("classic", "dim", true)).toEqual({
			dark: 4,
			depth: "classic",
			theme: "dark",
		});
	});
});
