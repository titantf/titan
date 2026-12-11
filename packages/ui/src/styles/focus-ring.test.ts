/// <reference types="bun" />
// WCAG 1.4.11: a half-transparent focus ring (`ring-ring/50`, the shadcn
// default) blends to ~1.5:1 on white. The ring tokens are checked at full
// opacity in globals.contrast.test.ts, so no focus ring / outline may add an
// alpha to them — in the primitives or in the apps that reuse the classes.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const DIRS = [
	"packages/ui/src",
	"apps/web/src",
	"apps/desktop/src",
	"apps/extension/entrypoints",
];
const SOURCE = /\.(?:tsx?|css)$/u;
const TEST_FILE = /\.test\.tsx?$/u;
/**
 * `ring-ring/50`, `outline-ring/40`, `ring-sidebar-ring/50` anywhere, and a
 * `focus-visible:` / `focus-within:` ring in the destructive colour with an
 * alpha (the faint `aria-invalid:ring-destructive/20` halo is a state cue,
 * not a focus indicator, and stays).
 */
const ALPHA_RING =
	/\b(?:ring|outline)-(?:ring|sidebar-ring)\/(?:\d+|\[[^\]]+\])|focus-(?:visible|within):(?:ring|outline)-destructive\/\d+/gu;

const BASE_OUTLINE = /@apply outline-ring;/u;

const walk = (dir: string, out: string[] = []): string[] => {
	let names: string[] = [];
	try {
		names = readdirSync(dir);
	} catch {
		return out;
	}
	for (const name of names) {
		if (name === "node_modules" || name.startsWith(".")) {
			continue;
		}
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (SOURCE.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
};

describe("focus rings", () => {
	test("no focus ring or outline draws the ring token with an alpha", () => {
		const hits: string[] = [];
		for (const dir of DIRS) {
			for (const file of walk(join(ROOT, dir))) {
				const matches = readFileSync(file, "utf8").match(ALPHA_RING);
				if (matches) {
					hits.push(`${file.slice(ROOT.length + 1)}: ${matches.join(", ")}`);
				}
			}
		}
		expect(hits).toEqual([]);
	});

	test("the base layer outlines focus with the opaque ring token", () => {
		const css = readFileSync(join(import.meta.dir, "globals.css"), "utf8");
		expect(css).toMatch(BASE_OUTLINE);
	});
});
