import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { BRAND_NEW, REBUILD, THEN_NOW } from "./legends-then-now-data";

const DRESSING = /\b(strange|unusual|vintage|genuine|haunted|level \d)\b/i;

const PUBLIC = join(import.meta.dir, "../../../public/legends/then-now");
const FUTURE_PROMISE = /\b(soon|coming|not yet|later|comes next)\b/i;
const copy = JSON.stringify([THEN_NOW, BRAND_NEW, REBUILD]);

describe("Titan 2 to Titan 3 band", () => {
	test("every pair has its old and its new picture", () => {
		for (const p of THEN_NOW) {
			expect(existsSync(join(PUBLIC, `old-${p.id}.webp`))).toBe(true);
			expect(existsSync(join(PUBLIC, `new-${p.id}.webp`))).toBe(true);
		}
	});

	test("every brand new feature has its picture and a site link", () => {
		for (const f of BRAND_NEW) {
			expect(existsSync(join(PUBLIC, `new-${f.id}.webp`))).toBe(true);
			expect(f.href.startsWith("/")).toBe(true);
		}
	});

	test("every feature is a name and one line, with no TF2 item dressing", () => {
		for (const f of BRAND_NEW) {
			expect(f.name.length).toBeGreaterThan(0);
			expect(f.line.length).toBeGreaterThan(0);
			expect(Object.keys(f).sort()).toEqual(["href", "id", "line", "name"]);
			expect(`${f.name} ${f.line}`).not.toMatch(DRESSING);
		}
	});

	test("the Wardrobe is not its own feature: it is part of the Loadout", () => {
		expect(BRAND_NEW.some((f) => f.href === "/wardrobe")).toBe(false);
	});

	test("ids are unique", () => {
		expect(new Set(THEN_NOW.map((p) => p.id)).size).toBe(THEN_NOW.length);
		expect(new Set(BRAND_NEW.map((f) => f.id)).size).toBe(BRAND_NEW.length);
	});

	test("claims only what is out, with no em dashes", () => {
		expect(copy).not.toMatch(FUTURE_PROMISE);
		expect(copy).not.toContain("—");
	});
});
