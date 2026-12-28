/// <reference types="bun" />
/**
 * A not found page without its own title leaves the browser tab at the bare
 * site name, so somebody with ten tabs open cannot tell which one is broken.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const APP = join(import.meta.dir, "../app");
const TITLE = /export const metadata: Metadata = \{ title: \S/;
const MISSING_TITLE = /return \{ title: "([^"]+)" \}/;

/** A dialog over a page keeps that page's title. */
const PAGES = readdirSync(APP, { encoding: "utf8", recursive: true })
	.map((path) => path.replaceAll("\\", "/"))
	.filter(
		(path) => path.endsWith("not-found.tsx") && !path.includes("@modal/")
	);

describe("not-found.tsx", () => {
	test("there are some to check", () => {
		expect(PAGES.length).toBeGreaterThan(10);
	});

	test("each one names the browser tab", () => {
		const bare = PAGES.filter(
			(path) => !TITLE.test(readFileSync(join(APP, path), "utf8"))
		);
		expect(bare).toEqual([]);
	});

	// The admin pages have a title template of their own.
	test("each one outside the admin ends its title with the site's name", () => {
		const plain = PAGES.filter(
			(path) =>
				!(
					path.includes("(admin)/") ||
					readFileSync(join(APP, path), "utf8").includes("title: missingTitle(")
				)
		);
		expect(plain).toEqual([]);
	});

	// The browser takes the page's own title over the one of not-found.tsx.
	test("the page beside it says the same when nothing is there", () => {
		const other = PAGES.flatMap((path) => {
			const page = join(APP, path.replace("not-found.tsx", "page.tsx"));
			if (!existsSync(page)) {
				return [];
			}
			const source = readFileSync(page, "utf8");
			const missing = MISSING_TITLE.exec(source)?.[1];
			const own = readFileSync(join(APP, path), "utf8");
			const same = missing ? own.includes(`"${missing}"`) : true;
			return same && source.includes("etadata") ? [] : [path];
		});
		expect(other).toEqual([]);
	});
});
