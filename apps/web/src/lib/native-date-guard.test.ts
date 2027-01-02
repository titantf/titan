import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * The browser's own date and time inputs open a plain grey picker that looks
 * nothing like the site, and another one in every browser (#6992). Every date
 * is `DateField` from packages/site (components/core/date-field.tsx).
 */
const ROOT = join(import.meta.dir, "../../../..");
/** As `type="date"`, `type={"date"}`, or from a map like `{ date: "date" }`. */
const NATIVE =
	/\btype=\{?\s*["'](?:date|time|month|week)["']|["']datetime-local["']|\b(date|time|month|week): ["']\1["']/;
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;

describe("native date fields", () => {
	test("nothing opens the browser's own date picker", () => {
		const files = [
			"apps/desktop/src",
			"apps/web/src",
			"packages/site/src",
			"packages/ui/src",
		].flatMap((dir) =>
			readdirSync(join(ROOT, dir), { recursive: true })
				.map((file) => join(dir, String(file)))
				.filter((file) => file.endsWith(".tsx"))
		);
		const found = files.filter((file) =>
			NATIVE.test(readFileSync(join(ROOT, file), "utf8").replace(COMMENT, ""))
		);
		expect(files.length).toBeGreaterThan(500);
		expect(found).toEqual([]);
	});

	test("the check sees a native date field", () => {
		for (const code of [
			'<Input type="date" />',
			'<input type={"time"} />',
			'type={staff ? "datetime-local" : "text"}',
			'const INPUT_TYPE = { date: "date" };',
		]) {
			expect([code, NATIVE.test(code)]).toEqual([code, true]);
		}
		expect(NATIVE.test('<DateField kind="date" />')).toBe(false);
	});
});
