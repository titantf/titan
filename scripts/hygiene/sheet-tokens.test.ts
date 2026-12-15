// The docs site cannot import the UI package's styles, so it repeats the
// floating sheet gap and radius. This keeps both copies the same, so a drawer
// on the docs looks like one on the site.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SITE = "packages/ui/src/styles/sheet-motion.css";
const DOCS = "apps/fumadocs/src/app/global.css";
const TOKEN = /(--sheet-[a-z-]+):\s*([^;]+);/g;
/** The tokens both copies carry (the site has more for the bottom sheet). */
const SHARED = new Set(["--sheet-gap", "--sheet-gap-bottom", "--sheet-radius"]);

/** Every --sheet-* declaration in the file, in order, as "name: value". */
function sheetTokens(file: string): string[] {
	const css = readFileSync(join(ROOT, file), "utf8");
	return [...css.matchAll(TOKEN)]
		.filter(([, name]) => SHARED.has(name ?? ""))
		.map(([, name, value]) => `${name}: ${value.trim()}`);
}

describe("floating sheet tokens", () => {
	test("the site defines the gap, the bottom gap and the radius", () => {
		const site = sheetTokens(SITE);
		expect(site).toContain("--sheet-gap: 0.5rem");
		expect(site.some((t) => t.startsWith("--sheet-gap-bottom:"))).toBe(true);
		expect(site.some((t) => t.startsWith("--sheet-radius:"))).toBe(true);
	});

	test("the docs use the same values as the site", () => {
		expect(sheetTokens(DOCS)).toEqual(sheetTokens(SITE));
	});
});
