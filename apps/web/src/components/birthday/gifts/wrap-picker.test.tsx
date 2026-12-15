import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { WrapPicker } from "./wrap-picker";
import { BIRTHDAY_WRAP_CHOICES } from "./wraps";

const html = renderToStaticMarkup(
	<WrapPicker onChange={() => undefined} value="party" />
);
const ROW_CLASS = /<div class="([^"]*)"/;
const TILE_CLASS = /<label class="([^"]*)"/g;

describe("WrapPicker", () => {
	test("on a phone every paper sits in one row (one grid column per paper)", () => {
		const row = html.match(ROW_CLASS)?.[1] ?? "";
		expect(row.split(" ")).toContain(
			`grid-cols-${BIRTHDAY_WRAP_CHOICES.length}`
		);
	});

	test("tiles have a fixed width only from sm up, so they can shrink on a phone", () => {
		const tiles = [...html.matchAll(TILE_CLASS)].map((m) => m[1].split(" "));
		expect(tiles).toHaveLength(BIRTHDAY_WRAP_CHOICES.length);
		for (const classes of tiles) {
			expect(classes).toContain("min-w-0");
			expect(classes).toContain("sm:w-24");
			expect(classes).not.toContain("w-24");
		}
	});

	test("each paper is a radio with its label", () => {
		for (const { wrap, label } of BIRTHDAY_WRAP_CHOICES) {
			expect(html).toContain(`value="${wrap}"`);
			expect(html).toContain(label);
		}
	});
});
