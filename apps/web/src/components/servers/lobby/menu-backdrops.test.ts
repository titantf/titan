import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
	drawFromBag,
	MENU_BACKDROPS,
	menuSrc,
	menuSrcSet,
} from "./menu-backdrops";

const PUBLIC = join(import.meta.dir, "../../../../public");

describe("drawFromBag", () => {
	test("shows every backdrop once before any repeats", () => {
		let bag: string[] | null = null;
		const seen: string[] = [];
		for (const _ of MENU_BACKDROPS) {
			const next = drawFromBag(bag);
			seen.push(next.pick.key);
			({ bag } = next);
		}
		expect(new Set(seen).size).toBe(MENU_BACKDROPS.length);
		expect(bag).toEqual([]);
	});

	test("refills an empty, missing or stale bag", () => {
		for (const bag of [null, [], ["gone-from-the-game"]]) {
			const next = drawFromBag(bag, () => 0);
			expect(next.bag).toHaveLength(MENU_BACKDROPS.length - 1);
		}
	});

	test("takes the next key of a kept bag", () => {
		expect(drawFromBag(["mvm", "upward"]).pick.key).toBe("mvm");
		expect(drawFromBag(["mvm", "upward"]).bag).toEqual(["upward"]);
	});
});

describe("menu pictures", () => {
	test("every listed size is served in both formats", () => {
		for (const b of MENU_BACKDROPS) {
			for (const w of b.widths) {
				for (const ext of ["avif", "webp"]) {
					const file = join(PUBLIC, `servers/menu/${b.key}-${w}.${ext}`);
					expect(existsSync(file)).toBe(true);
				}
			}
		}
	});

	test("srcset and fallback point at the served files", () => {
		const mvm = MENU_BACKDROPS.find((b) => b.key === "mvm");
		if (!mvm) {
			throw new Error("mvm missing");
		}
		expect(menuSrcSet(mvm, "avif")).toBe(
			"/servers/menu/mvm-1280.avif 1280w, /servers/menu/mvm-1920.avif 1920w, /servers/menu/mvm-2560.avif 2560w"
		);
		expect(menuSrc(mvm)).toBe("/servers/menu/mvm-2560.webp");
	});
});
