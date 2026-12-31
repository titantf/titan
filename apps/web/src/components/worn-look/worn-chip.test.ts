/// <reference types="bun" />
import { expect, test } from "bun:test";
import { join } from "node:path";
import { readStylesheet } from "@/lib/read-stylesheet";

const TOUCH_CHIP =
	/@media \(pointer: coarse\) \{\s*\.worn-chip \{\s*min-height: 44px;\s*\}/;
const TOUCH_ARROW = /\.worn-chip-icon \{\s*min-width: 44px;\s*\}/;

const css = readStylesheet(join(import.meta.dir, "..", "..", "worn-look.css"));

test("class and team buttons on a figure are finger-sized on touch", () => {
	expect(css).toMatch(TOUCH_CHIP);
	expect(css).toMatch(TOUCH_ARROW);
});
