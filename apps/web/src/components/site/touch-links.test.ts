import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

/** The line that closes an opening tag. */
const TAG_END = /\n\t*>\n/;

/** The opening tags of `name` in a file, up to the end of their props. */
const openTags = (file: string, name: string) =>
	readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
		.split(`<${name}\n`)
		.slice(1)
		.map((rest) => rest.split(TAG_END)[0] ?? "");

// Links that look like a button, but are not the shared one, get no finger's
// room from touch-area.css. The section tabs sit in a strip that cuts off
// what sticks out, so theirs is their own height.
test.each([
	["forum/forum-list-page.tsx", "a", "TAP_TALL"],
	["forum/forum-mobile-nav.tsx", "Link", "TAP_TALL"],
	["gallery/gallery-hero.tsx", "Link", "TAP_TALL"],
	["site/sub-nav.tsx", "Link", "pointer-coarse:min-h-[44px]"],
])("the link in %s is 44px high for a finger", (file, name, area) => {
	const links = openTags(file, name);
	expect(links).toHaveLength(1);
	expect(links[0]).toContain(area);
});
