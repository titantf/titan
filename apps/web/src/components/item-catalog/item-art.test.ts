/// <reference types="bun" />
// Below 768px an item opens in a bottom drawer of half the screen: a picture as
// wide as the drawer leaves no room for the name. The page and its loading
// blocks have the same size, so nothing jumps.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path: string) =>
	readFileSync(join(import.meta.dir, path), "utf8");

test("the picture is small until the page has two columns", () => {
	const page = read("item-detail.tsx");
	expect(page).toContain('className="max-w-40 md:max-w-[320px]"');
	expect(page).toContain("md:grid-cols-[minmax(0,320px)_1fr]");
});

test("the loading picture has the size of the real one", () => {
	const shapes = read("../site/route-dialog/shapes.tsx");
	expect(shapes).toContain(
		"aspect-square max-w-40 rounded-xl md:max-w-[320px]"
	);
});
