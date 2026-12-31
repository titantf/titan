/// <reference types="bun" />

// #1925: an item that is a currency is the 3D coin of the coinflip page. Its
// picture and its name are there from the first paint, and the coin's code
// comes later.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { ItemTile } from "./item-tile";

const CREDITS = {
	image: "images/items/credits_medium.png",
	name: "Credits",
	quality: "Mythic",
	type: "Display",
};
const STATIC_COIN = /^import [^;]*from "[^"]*\/coin-(?:3d|runtime|scene)";/m;

const draw = (turning: boolean) =>
	renderWithSwitches(
		<ItemTile
			item={CREDITS}
			preview={false}
			tooltip={false}
			turning={turning}
		/>,
		null
	);
const count = (html: string, what: string) => html.split(what).length - 1;

test.each([false, true])(
	"a coin item shows its picture and its name (turning: %p)",
	(turning) => {
		const html = draw(turning);
		expect(count(html, "<img")).toBe(1);
		expect(html).toContain('src="/art/currency/credits.webp"');
		expect(html).toContain('alt="Credits"');
		// Nothing turns before the browser says it may.
		expect(html).not.toContain("data-live");
	}
);

test("an item picture does not bring the coin's code along", () => {
	const read = (file: string) =>
		readFileSync(join(import.meta.dir, file), "utf8");
	expect(read("item-photo.tsx")).toContain(
		'import("@/components/core/coin/coin-3d")'
	);
	expect(read("item-photo.tsx")).not.toMatch(STATIC_COIN);
	expect(read("item-image.tsx")).not.toMatch(STATIC_COIN);
});
