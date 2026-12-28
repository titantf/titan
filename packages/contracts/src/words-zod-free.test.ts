import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

// These files hold words and limits that pages show. The files with the schemas
// next to them bring zod, which a page that only shows a word does not need.
const ZOD_FREE = [
	"./application-text.ts",
	"./bug-report-text.ts",
	"./card-designer-position.ts",
	"./sponsorship-text.ts",
	"./staff-positions.ts",
	"./workshop-review-text.ts",
];

const IMPORT_RE = /^(?:import|export)\s(?!type\b)[^;]*?from\s+"([^"]+)";/gm;

/** Everything `file` loads: packages by name, files of this package by URL. */
function loads(file: URL, seen = new Set<string>()): Set<string> {
	if (seen.has(file.href)) {
		return seen;
	}
	seen.add(file.href);
	for (const [, from = ""] of readFileSync(file, "utf8").matchAll(IMPORT_RE)) {
		if (from.startsWith(".")) {
			const next = [`${from}.ts`, `${from}/index.ts`]
				.map((path) => new URL(path, file))
				.find((url) => existsSync(url));
			expect(next, `${from} in ${file.pathname}`).toBeDefined();
			loads(next as URL, seen);
		} else {
			seen.add(from);
		}
	}
	return seen;
}

describe("words for pages come without zod", () => {
	for (const file of ZOD_FREE) {
		test(file, () => {
			expect(loads(new URL(file, import.meta.url)).has("zod")).toBe(false);
		});
	}
});
