/// <reference types="bun" />
// Every window that is a drawer on a phone comes from the shared parts, so
// one place decides its gap, its corners, its handle and that a tap outside
// closes it (#4582).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

const ROOT = join(import.meta.dir, "../../../..");
const SHARED = "packages/ui/src/components/";
const TEST_FILE = /\.test\.tsx?$/;
const RAW_WINDOW =
	/from "@base-ui\/react\/(?:alert-dialog|autocomplete|combobox|context-menu|dialog|drawer|menu|popover|preview-card|select)"/;
const IGNORES_OUTSIDE = /\bdisablePointerDismissal\b/;
const OWN_CARD = /<HoverCardPrimitive\.Popup\b/;

const SOURCES = [
	"apps/desktop/src",
	"apps/web/src",
	"packages/site/src",
	"packages/ui/src",
]
	.flatMap((folder) =>
		[...new Glob("**/*.{ts,tsx}").scanSync({ cwd: join(ROOT, folder) })].map(
			(file) => `${folder}/${file.replaceAll("\\", "/")}`
		)
	)
	.filter((file) => !TEST_FILE.test(file))
	.map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }));

const filesWith = (pattern: RegExp) =>
	SOURCES.filter(({ text }) => pattern.test(text)).map(({ file }) => file);

describe("windows that are drawers on a phone", () => {
	test("are made of the shared parts", () => {
		const own = filesWith(RAW_WINDOW).filter(
			(file) => !file.startsWith(SHARED)
		);
		expect(own).toEqual([]);
	});

	// To ask first, use useAskBeforeClose (ask-before-close.tsx).
	test("never ignore a tap outside", () => {
		expect(filesWith(IGNORES_OUTSIDE)).toEqual([]);
	});

	test("a card with its own popup has the backdrop to tap", () => {
		const cards = filesWith(OWN_CARD);
		expect(cards.length).toBeGreaterThan(0);
		for (const file of cards) {
			const text = SOURCES.find((source) => source.file === file)?.text;
			expect(text).toContain("<HoverCardBackdrop ");
			expect(text).toContain("menu-on-phone");
		}
	});

	test("have the handle, which also closes them on Back", () => {
		for (const name of ["alert-dialog", "dialog", "sheet"]) {
			const source = SOURCES.find(
				({ file }) => file === `${SHARED}${name}.tsx`
			);
			expect(source?.text).toContain("<DrawerGrip");
		}
		const grip = SOURCES.find(
			({ file }) => file === `${SHARED}drawer-grip.tsx`
		);
		expect(grip?.text).toContain("closeOnBack(");
	});
});
