/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (file: string) =>
	readFileSync(new URL(file, import.meta.url), "utf8");

describe("the address of the medal collection", () => {
	test("changes without reading the page from the server again", () => {
		// The router ran the server page, with its six reads, for each filter and
		// each step in the viewer: the next medal came about a second late.
		const source = read("./medal-collection.tsx");
		expect(source).toContain("window.history.pushState(");
		expect(source).toContain("window.history.replaceState(");
		expect(source).toContain("go={showAddress}");
		for (const move of ["push", "replace", "back"]) {
			expect(source).not.toContain(`router.${move}(`);
		}
	});

	test("Back out of the full screen leaves the sheet for the next medal", () => {
		expect(read("./medal-viewer.tsx")).toContain(
			"if (closed) {\n\t\t\tsetFull(false);"
		);
	});
});
