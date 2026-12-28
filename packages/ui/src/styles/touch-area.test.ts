/// <reference types="bun" />
// WCAG 2.5.8: on a touch screen the shared controls take a tap in an area of
// 44px, and small links in a line in one of 24px. The areas are invisible, so
// nothing on the page shows when one goes missing.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

const COMMENTS = /\/\*[\s\S]*?\*\//g;
const TOUCH_ONLY = /^\s*@layer components \{\s*@media \(pointer: coarse\) \{/;
const REACH_44 = /min\(0px, \(100% - 44px\) \/ 2\)/g;

const css = read("packages/ui/src/styles/touch-area.css").replace(COMMENTS, "");
const tapArea = read("packages/site/src/lib/tap-area.ts");

/** The whole string of a constant in tap-area.ts. */
const constant = (name: string): string =>
	tapArea.match(new RegExp(`${name} =\\s*["\`]([^"\`]+)["\`]`))?.[1] ?? "";

describe("touch areas", () => {
	test("the stylesheet is loaded and only counts on a touch screen", () => {
		expect(read("packages/ui/src/styles/globals.css")).toContain(
			'@import "./touch-area.css";'
		);
		expect(css).toMatch(TOUCH_ONLY);
	});

	test("shared buttons, toggles, selects and tabs reach 44px", () => {
		expect(css.match(REACH_44)).toHaveLength(3);
		for (const hook of [
			'[class~="group/button"]',
			'[class~="group/toggle"]',
			'[data-slot="select-trigger"]',
			'[data-slot="tabs-trigger"]',
		]) {
			expect(css).toContain(hook);
		}
	});

	test("the controls still carry the names the stylesheet looks for", () => {
		const parts: [file: string, hook: string][] = [
			["button", "group/button"],
			["toggle", "group/toggle"],
			["select", 'data-slot="select-trigger"'],
			["tabs", 'data-slot="tabs-trigger"'],
		];
		for (const [file, hook] of parts) {
			expect(read(`packages/ui/src/components/${file}.tsx`)).toContain(hook);
		}
	});

	test("a switch and a slider thumb reach 44px", () => {
		expect(read("packages/ui/src/components/switch.tsx")).toContain(
			"pointer-coarse:after:inset-y-[min(0px,calc((100%-44px)/2))]"
		);
		expect(read("packages/ui/src/components/slider.tsx")).toContain(
			"pointer-coarse:after:inset-[min(0px,calc((100%-44px)/2))]"
		);
	});

	test("TAP_AREA and TAP_TALL are 44px high and TAP_LINE at least 24px", () => {
		expect(constant("TAP_AREA")).toContain("max-md:after:h-[44px]");
		expect(constant("TAP_TALL")).toContain(
			"pointer-coarse:after:inset-y-[min(0px,calc((100%-44px)/2))]"
		);
		expect(constant("TAP_LINE")).toContain(
			"pointer-coarse:after:inset-[min(0px,calc((100%-24px)/2))]"
		);
	});

	test("the like count does not lie on the heart", () => {
		expect(
			read("packages/site/src/components/social/like-button.tsx")
		).toContain("pointer-coarse:after:w-full");
	});
});
