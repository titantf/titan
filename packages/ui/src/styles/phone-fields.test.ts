/// <reference types="bun" />
// An iPhone zooms the page in when a field with text under 16px gets the focus
// (titan#2071). On its side a phone is wider than `md`, where the shared fields
// ask for a smaller size: they zoomed there.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

const UPRIGHT = "(max-width: 767.98px) and (pointer: coarse)";
const ON_ITS_SIDE = "(max-height: 500px) and (pointer: coarse)";
const SMALL_FROM_MD = /md:text-(?:xs|sm|\[1[0-5]px\])(?=[\s"])/g;

const css = read("packages/ui/src/styles/phone-fields.css");

describe("fields on a phone", () => {
	test("the stylesheet is loaded", () => {
		expect(read("packages/ui/src/styles/globals.css")).toContain(
			'phone-fields.css"'
		);
	});

	test("keep 16px upright and on its side", () => {
		expect(css.split(UPRIGHT).length - 1).toBe(2);
		expect(css.split(ON_ITS_SIDE).length - 1).toBe(3);
	});

	test("the smaller size of every shared field is known", () => {
		for (const file of [
			"packages/ui/src/components/input.tsx",
			"packages/ui/src/components/textarea.tsx",
			"packages/site/src/components/chat/message-box.tsx",
			"packages/site/src/components/chat/search-pill.tsx",
			"packages/site/src/components/social/markdown-editor.tsx",
		]) {
			const sizes = read(file).match(SMALL_FROM_MD) ?? [];
			expect(sizes.length).toBeGreaterThan(0);
			for (const size of sizes) {
				expect(css).toContain(`[class~="${size}"]`);
			}
		}
	});
});
