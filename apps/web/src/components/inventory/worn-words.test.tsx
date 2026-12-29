/// <reference types="bun" />
// A shop tile's button is about 118px wide inside: "Equipped · A, Consumable
// 7" was cut there at every width.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { type BriefWorn, WornWords } from "./worn-words";

const render = (brief: BriefWorn) =>
	renderToStaticMarkup(
		<WornWords brief={brief} label="Equipped" where="A, Consumable 7" />
	);

test("a tile shows only Equipped, and a screen reader still says where", () => {
	expect(render("always")).toBe(
		'Equipped<span class="sr-only"> · A, Consumable 7</span>'
	);
});

test("a row leaves the slot out on a phone only", () => {
	expect(render(true)).toContain('class="max-md:hidden"');
});

test("with room, the slot is in sight", () => {
	expect(render(false)).toBe("Equipped<span> · A, Consumable 7</span>");
});
