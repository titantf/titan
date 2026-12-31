/// <reference types="bun" />
// Low performance mode takes the blur away and gives see-through elements a
// solid colour instead, but only for a background they really have (#1720).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { buttonVariants } from "../components/button";

const css = readFileSync(join(import.meta.dir, "lite.css"), "utf8");
const RULE = /([^{}]+)\{\s*background-color: var\(--(\w+)\);\s*\}/gu;
const OWN = /\[class(\^|\*)="([^"]*bg-[^"]*)"\]/gu;

/** The colour lite.css puts on a blurred element with these classes. */
function solidColour(classes: string): string | null {
	for (const [, selector = "", colour = ""] of css.matchAll(RULE)) {
		for (const [, how, value = ""] of selector.matchAll(OWN)) {
			if (how === "^" ? classes.startsWith(value) : classes.includes(value)) {
				return colour;
			}
		}
	}
	return null;
}

describe("low performance mode", () => {
	// The browser's default is a transition of `all`: with 0.01ms, a changed
	// size stayed old for a frame and the page jumped (#5697).
	test("an element without a transition of its own runs none", () => {
		const base = css.slice(css.indexOf("@layer base {"));
		const [lite = "", reduced = ""] = base.split(
			"@media (prefers-reduced-motion: reduce)"
		);
		expect(lite).toContain(":where(:root[data-lite], :root[data-lite] *)");
		expect(lite).toContain("transition-property: none;");
		expect(reduced).toContain("transition-property: none;");
		// `!important` in a layer would beat the transitions of the elements.
		expect(base).not.toContain("transition-property: none !important");
	});

	test("a see-through background turns solid", () => {
		expect(solidColour("bg-background/85 px-3 backdrop-blur")).toBe(
			"background"
		);
		expect(solidColour("flex bg-muted/55 backdrop-blur-xl")).toBe("muted");
		expect(solidColour("flex bg-popover/95 backdrop-blur")).toBe("popover");
	});

	test("a hover colour is not the background", () => {
		const onPicture = buttonVariants({
			className: "bg-black/45 text-white backdrop-blur-sm",
			variant: "ghost",
		});
		expect(onPicture).toContain("hover:bg-muted/50");
		expect(solidColour(onPicture)).toBeNull();
	});
});
