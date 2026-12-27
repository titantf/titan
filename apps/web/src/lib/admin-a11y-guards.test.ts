/// <reference types="bun" />

/**
 * Static accessibility guards over the staff pages: faults that compiled and
 * looked fine, but left staff on a keyboard, a screen reader or a phone with
 * large text behind. Each check names the files that regress.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const COMPONENTS = join(import.meta.dir, "../components");
const CHART = join(
	import.meta.dir,
	"../../../../packages/ui/src/components/chart.tsx"
);

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const STAFF = /(?:^|\/)(?:admin(?:-[\w-]+)?|staff-profile)(?:\/|\.tsx$)/;
const CHART_TAG = /<(?:Area|Bar|Line)Chart\b[^>]*>/g;
const CHART_NAME = /aria-label=|accessibilityLayer=\{false\}/;
const CHART_RING = /\.recharts-surface:focus-visible\]:ring-2/;
const OWN_LIST_END = /: "Load more"\}|>\s*Load more\s*</;
const PLAIN_SEARCH = /<Input\b[^>]*?aria-label="Search [^>]*>/;
const FIXED_BAR = /className="flex items-center gap-2">\s*<SearchField\b/;
const GREYED_ROW = /!\w+\.enabled && "opacity-\d+"/;
const BUTTON_NAME = /^\t+(?:aria-label|label)=(.+)$/gm;
const NAMES_THE_ROW = /\$\{name\}/;

/** Loads more pictures along a strip that scrolls sideways, not down. */
const SIDEWAYS = ["admin/gallery/review-desk.tsx"];

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (TSX.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
}

const PAGES = walk(COMPONENTS)
	.map((path) => ({
		file: relative(COMPONENTS, path).replaceAll("\\", "/"),
		path,
	}))
	.filter(({ file }) => STAFF.test(file))
	.map(({ file, path }) => ({ file, src: readFileSync(path, "utf8") }));

const sourceOf = (file: string) =>
	PAGES.find((page) => page.file === file)?.src ?? "";

const filesWith = (pattern: RegExp) =>
	PAGES.filter(({ src }) => pattern.test(src)).map(({ file }) => file);

describe("the staff pages for everyone", () => {
	test("finds the staff components", () => {
		expect(PAGES.length).toBeGreaterThan(100);
		expect(sourceOf("commerce/admin-orders.tsx")).not.toBe("");
	});

	test("a chart that takes the keyboard has a name and a focus ring", () => {
		const nameless = PAGES.flatMap(({ file, src }) =>
			(src.match(CHART_TAG) ?? [])
				.filter((tag) => !CHART_NAME.test(tag))
				.map(() => file)
		);
		expect(nameless).toEqual([]);
		expect(readFileSync(CHART, "utf8")).toMatch(CHART_RING);
	});

	test("the buttons of a server row say which server", () => {
		const src = sourceOf("servers/admin/registry-row.tsx");
		const names = [...src.matchAll(BUTTON_NAME)].map((match) => match[1] ?? "");
		expect(names.length).toBeGreaterThanOrEqual(5);
		expect(names.filter((name) => !NAMES_THE_ROW.test(name))).toEqual([]);
	});

	test("lists end in InfiniteEnd, not in a button of their own", () => {
		const own = filesWith(OWN_LIST_END);
		expect(own.filter((file) => !SIDEWAYS.includes(file))).toEqual([]);
	});

	test("a search box is a SearchField, with its × and Escape", () => {
		expect(filesWith(PLAIN_SEARCH)).toEqual([]);
	});

	test("a search box and its filters wrap when the text is large", () => {
		expect(filesWith(FIXED_BAR)).toEqual([]);
	});

	test("a row that is off says so in words, not by fading", () => {
		expect(filesWith(GREYED_ROW)).toEqual([]);
	});
});
