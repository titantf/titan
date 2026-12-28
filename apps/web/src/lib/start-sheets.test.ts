/**
 * What starts with every page brings no stylesheet of its own (#1459). Such a
 * sheet arrives after the page is drawn, and a new sheet makes the browser
 * work out the styles of the whole page again: a second on a slow phone.
 * Its styles belong in index.css.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const SRC = join(import.meta.dir, "..");
const REPO = join(SRC, "../../..");
const SITE = join(REPO, "packages/site/src");
const UI = join(REPO, "packages/ui/src");

const COMMENTS = /\/\*[\s\S]*?\*\//g;
/** `import "x"`, `import … from "x"` and `export … from "x"`, not types. */
const IMPORTS =
	/^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\s+from\s+)?"([^"]+)"/gm;
const LATER = /import\(\s*"([^"]+)"\s*\)/g;
const LAZY = /-lazy$/;
const ENDINGS = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"];

function fileOf(from: string, name: string): string | null {
	let places: string[] = [];
	if (name.startsWith("@/")) {
		places = [join(SRC, name.slice(2)), join(SITE, name.slice(2))];
	} else if (name.startsWith("@hype/ui/")) {
		places = [join(UI, name.slice("@hype/ui/".length))];
	} else if (name.startsWith(".")) {
		places = [join(dirname(from), name)];
	}
	for (const place of places) {
		for (const ending of ENDINGS) {
			const file = place + ending;
			if (existsSync(file) && statSync(file).isFile()) {
				return file;
			}
		}
	}
	return null;
}

const read = (file: string) => readFileSync(file, "utf8").replace(COMMENTS, "");
const namesIn = (text: string, pattern: RegExp) =>
	[...text.matchAll(pattern)].map(([, name]) => name ?? "");

/** The sheets a file brings with it, each as "sheet (by component)". */
function sheetsOf(start: string): string[] {
	const seen = new Set([start]);
	const sheets: string[] = [];
	for (const file of seen) {
		for (const name of namesIn(read(file), IMPORTS)) {
			const next = fileOf(file, name);
			if (next?.endsWith(".css")) {
				sheets.push(`${relative(REPO, next)} (by ${relative(REPO, file)})`);
			} else if (next) {
				seen.add(next);
			}
		}
	}
	return sheets;
}

/** The parts providers.tsx mounts once a page runs, without the item slots. */
const providers = join(SRC, "components/providers.tsx");
const mounted = read(providers).split("setItemSlots({")[0] ?? "";
/** The parts of the site's frame that load by themselves (`…-lazy.tsx`). */
const frame = join(SRC, "app/(site)/layout.tsx");
const lazy = namesIn(read(frame), IMPORTS)
	.filter((name) => LAZY.test(name))
	.map((name) => fileOf(frame, name) ?? name);

const parts = [
	...namesIn(mounted, LATER).map((name) => ({ from: providers, name })),
	...lazy.flatMap((from) =>
		namesIn(read(from), LATER).map((name) => ({ from, name }))
	),
];

describe("parts that start with every page", () => {
	test("the item card and the trade window are among them", () => {
		const names = parts.map(({ name }) => name).join(" ");
		expect(names).toContain("item-preview-host");
		expect(names).toContain("live-trade-float");
	});

	for (const { from, name } of parts) {
		test(`${name} brings no sheet of its own`, () => {
			const file = fileOf(from, name);
			expect(file).not.toBeNull();
			expect(sheetsOf(file ?? from)).toEqual([]);
		});
	}
});
