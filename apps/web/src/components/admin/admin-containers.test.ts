import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	firstFiles,
	openingTags,
	pageName,
	pages,
	SRC,
} from "./admin-page-files";

/*
 * Every staff page sits in the site's page container (PageContainer, or
 * StaffPage around it) and sets no width of its own (#1665). A page that
 * really needs the whole window marks it with `data-shell-wide` and is named
 * here with the reason.
 */
const FULL_WIDTH: Record<string, string> = {};

const CONTAINER = /<(?:PageContainer|StaffPage)\b/;
const CONTAINER_TAGS = /<(?:PageContainer|StaffPage|HistoryView)\b/g;
const OWN_WIDTH = /\bmax-w-/;
const CENTRED_BOX = /["\s]mx-auto\b[^"]*\bmax-w-|\bmax-w-[^"]*\smx-auto\b/;
const WIDE = /\bdata-shell-wide\b/;

/** The files, from the page down, that hold its containers. */
const containerFiles = (page: string) =>
	firstFiles(page, (source) => CONTAINER.test(source));

describe("staff pages share the site's page container", () => {
	test("every page has one", () => {
		expect(pages.length).toBeGreaterThan(60);
		const missing = pages.filter((page) => containerFiles(page).length === 0);
		expect(missing.map(pageName)).toEqual([]);
	});

	test("no page sets its own width", () => {
		const own = pages.filter((page) =>
			[page, ...containerFiles(page)].some((file) => {
				const source = readFileSync(file, "utf8");
				return (
					openingTags(source, CONTAINER_TAGS).some((tag) =>
						OWN_WIDTH.test(tag)
					) ||
					(file === page && CENTRED_BOX.test(source))
				);
			})
		);
		expect(own.map(pageName)).toEqual([]);
	});

	test("only a listed page takes the whole window", () => {
		const wide = pages.filter((page) =>
			[page, ...containerFiles(page)].some((file) =>
				WIDE.test(readFileSync(file, "utf8"))
			)
		);
		expect(wide.map(pageName)).toEqual(Object.keys(FULL_WIDTH).sort());
	});

	test("the console's page column is the site's", () => {
		for (const layout of ["app/(admin)/admin", "app/(site)"]) {
			const source = readFileSync(join(SRC, layout, "layout.tsx"), "utf8");
			expect(source).toContain("<ShellColumn");
			// Before the page, so a page that is still coming in does not move
			// sideways when it arrives (#1459).
			expect(source.indexOf("<RailBalance")).toBeGreaterThan(-1);
			expect(source.indexOf("<RailBalance")).toBeLessThan(
				source.indexOf('data-shell=""')
			);
			expect(source).toContain("SHELL_MEASURES");
		}
	});
});
