/// <reference types="bun" />
/**
 * The class picture is the largest thing on the Loadout page. A `dynamic` piece
 * with a loading block is a Suspense boundary: React sends it after the page,
 * hidden, and shows it only once scripts have run, so on a phone the picture
 * came a second after everything around it (#3116).
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROUTE = join(import.meta.dir, "../../app/(site)/loadout");
const source = (file: string) =>
	readFileSync(join(import.meta.dir, file), "utf8");

describe("the class picture of the Loadout page", () => {
	test("is in the first HTML, not in a piece that comes later", () => {
		const slots = source("loadout-slots.tsx");
		// With options, such as a loading block, `dynamic(` ends its line.
		expect(slots).toContain("const WeaponLoadout = dynamic(() =>\n");
		for (const file of ["loadout-slots.tsx", "loadout-manager.tsx"]) {
			expect(source(file)).not.toContain("<Suspense");
		}
	});

	test("does not wait behind a loading screen", () => {
		expect(existsSync(join(ROUTE, "page.tsx"))).toBe(true);
		for (const dir of [ROUTE, join(ROUTE, "..")]) {
			expect(existsSync(join(dir, "loading.tsx"))).toBe(false);
		}
	});
});
