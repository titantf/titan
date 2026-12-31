/// <reference types="bun" />
// The phone layout and the drawers change at one width (#1788): between two
// widths the phone bar showed while its bell opened a floating box.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

import { PHONE_QUERY, PHONE_WIDTH_REM } from "./phone";

const ROOT = join(import.meta.dir, "../../../..");
const WIDTHS = /@media \((?:min|max)-width: [^)]*\)/g;
const FORCED = /^\t+forceRender$/m;
const PX_WIDTH = /\((?:min|max)-width: [\d.]+px\)/;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("the phone width", () => {
	test("is Tailwind's md", () => {
		expect(PHONE_WIDTH_REM * 16).toBe(768);
		expect(PHONE_QUERY).toBe("(max-width: 47.99875rem)");
	});

	// Tailwind's `md` is in rem, which grows with the browser's text size. A
	// width in px stays: with large text the phone bar's menu opened nothing.
	test("is said in px nowhere", () => {
		const files = [
			"apps/web/src/item-preview-popup.css",
			"packages/ui/src/lib/phone.ts",
			"packages/ui/src/styles/drawer-phone.css",
			"packages/ui/src/styles/menu-phone.css",
			"packages/site/src/components/social/profile-hover.tsx",
		];
		for (const file of files) {
			expect(read(file)).not.toMatch(PX_WIDTH);
		}
	});

	test("the drawer styles change at it and at no other width", () => {
		const allowed = [
			`@media ${PHONE_QUERY}`,
			`@media (min-width: ${PHONE_WIDTH_REM}rem)`,
		];
		for (const file of ["drawer-phone.css", "menu-phone.css"]) {
			const widths = read(`packages/ui/src/styles/${file}`).match(WIDTHS) ?? [];
			expect(widths.length).toBeGreaterThan(0);
			for (const width of widths) {
				expect(allowed).toContain(width);
			}
		}
	});

	test("the drawer's handle and close button change with it", () => {
		const grip = read("packages/ui/src/components/drawer-grip.tsx");
		expect(grip).toContain(" md:hidden");
		const dialog = read("packages/ui/src/components/dialog.tsx");
		expect(dialog).toContain('drawer && "max-md:hidden"');
	});
});

// The Titan 3 player card floated in the middle of a phone. Only a window that
// fills the whole screen has its own layout there.
test("every dialog is a drawer on a phone, but for the item inspector", () => {
	const own = ["apps/web/src", "packages/site/src", "packages/ui/src"].flatMap(
		(folder) =>
			[...new Glob("**/*.tsx").scanSync({ cwd: join(ROOT, folder) })]
				.map((file) => `${folder}/${file.replaceAll("\\", "/")}`)
				.filter((file) => read(file).includes('phone="own"'))
	);
	expect(own).toEqual([
		"apps/web/src/components/items/inspect/item-inspect-window.tsx",
	]);
});

// "Ban" and "Place bid" were below the drawer's edge: those dialogs keep the
// header and the footer in their form (#2635).
test("a drawer pins the header and the footer of its form too", () => {
	const css = read("packages/ui/src/styles/drawer-phone.css");
	for (const part of ["header", "footer"]) {
		expect(css).toContain(
			`:is(.drawer-on-phone, .drawer-on-phone > form) > [data-slot$="-${part}"] {\n\t\t\tposition: sticky;`
		);
	}
});

// On a phone on its side the Filters drawer was a header and a footer with
// nothing between them, and a pinned footer lay over the field being typed in.
describe("a drawer on a phone on its side", () => {
	const css = read("packages/ui/src/styles/drawer-phone.css");
	const start = css.lastIndexOf("@media (max-height: 500px)");
	const side = css.slice(
		start,
		css.indexOf(`@media (min-width: ${PHONE_WIDTH_REM}rem)`)
	);
	const rule = (selector: string) => {
		const from = side.indexOf(selector);
		expect(from).toBeGreaterThan(-1);
		return side.slice(from, side.indexOf("}", from));
	};

	// The pinned parts have the same weight, so the later rule wins.
	test("has the last word over the pinned header and footer", () => {
		for (const part of ["header", "footer"]) {
			const pinned = `> [data-slot$="-${part}"] {\n\t\t\tposition: sticky;`;
			expect(css).toContain(pinned);
			expect(start).toBeGreaterThan(css.lastIndexOf(pinned));
		}
	});

	test("shows its list whole and scrolls as one", () => {
		const list = rule("> .overflow-y-auto {");
		expect(list).toContain("flex: none !important;");
		expect(list).toContain("max-height: none !important;");
		expect(list).toContain("overflow: visible !important;");
	});

	test("keeps the one row of buttons under the filters in reach", () => {
		const footer = rule('> .flex-row[data-slot="sheet-footer"] {');
		expect(footer).toContain("position: sticky;");
		const filters = read("apps/web/src/components/site/filter-sheet.tsx");
		expect(filters).toContain('<SheetFooter className="flex-row">');
	});

	test("pins no footer while the keyboard is up", () => {
		for (const footer of [
			'.drawer-on-phone[data-keyboard] > [data-slot$="-footer"]',
			'.drawer-on-phone[data-keyboard] > form > [data-slot$="-footer"]',
		]) {
			expect(rule(footer)).toContain("position: static;");
		}
	});
});

// The farm's Seed shop scrolled on into an empty box: the hidden words of its
// list were not held by the list, so they made the drawer itself longer.
test("a list that scrolls in a drawer holds what is placed in it", () => {
	const css = read("packages/ui/src/styles/drawer-phone.css");
	expect(css).toContain(
		".drawer-on-phone .overflow-y-auto:not(.absolute, .fixed, .sticky) {\n\t\t\tposition: relative;"
	);
});

// Tab, or Next on the keyboard, went to a field behind the pinned footer.
test("a drawer stops the focused field clear of its pinned parts", () => {
	const css = read("packages/ui/src/styles/drawer-phone.css");
	expect(css).toContain("scroll-padding-top: 8rem;");
	expect(css).toContain("scroll-padding-bottom: 6rem;");
});

// A shorter drawer over a taller one showed two handles and two close buttons
// (#1867). Base UI marks a window that has another one open over it.
describe("a drawer with another one open over it", () => {
	const COVERED = "[data-nested-dialog-open]";
	const WINDOWS = {
		"alert-dialog.tsx": "drawer-on-phone",
		"bottom-sheet.tsx": "bottom-sheet",
		"dialog.tsx": "drawer-on-phone",
		"sheet.tsx": "motion-sheet",
	};
	const css = read("packages/ui/src/styles/drawer-phone.css");

	test("is out of sight, on a phone only", () => {
		const phone = css.slice(
			css.indexOf(`@media ${PHONE_QUERY}`),
			css.indexOf(`@media (min-width: ${PHONE_WIDTH_REM}rem)`)
		);
		for (const name of new Set(Object.values(WINDOWS))) {
			expect(phone).toContain(`.${name}${COVERED}`);
		}
		expect(css.split(COVERED).length).toBe(phone.split(COVERED).length);
	});

	test("every window has the class", () => {
		for (const [file, name] of Object.entries(WINDOWS)) {
			const source = read(`packages/ui/src/components/${file}`);
			expect(source).toMatch(new RegExp(`["\\s]${name}["\\s]`));
		}
	});

	// Base UI leaves out the backdrop of a window over another one, and a tap
	// outside only closes a window by its own backdrop (#4582). So each draws
	// one, see-through on a phone: hidden, it could not be tapped.
	test("has a backdrop of its own to tap, but no second dimming", () => {
		for (const file of Object.keys(WINDOWS)) {
			const source = read(`packages/ui/src/components/${file}`);
			expect(source).toMatch(FORCED);
		}
		for (const nested of [
			".motion-backdrop:has(~ .drawer-on-phone[data-nested]) {",
			".motion-backdrop:has(~ :is(.motion-sheet, .bottom-sheet)[data-nested]) {",
		]) {
			const from = css.indexOf(nested);
			expect(from).toBeGreaterThan(-1);
			const rule = css.slice(from, css.indexOf("}", from));
			expect(rule).toContain("background-color: transparent !important;");
			expect(rule).not.toContain("display");
			expect(rule).not.toContain("pointer-events");
		}
	});
});
