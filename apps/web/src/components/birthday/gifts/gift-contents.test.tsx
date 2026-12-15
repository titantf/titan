import { describe, expect, test } from "bun:test";
import type { BirthdayGiftItem } from "@hype/contracts/birthday-gifts";
import { renderToStaticMarkup } from "react-dom/server";

import { GiftContentsLine } from "./gift-contents";

const item = (n: number): BirthdayGiftItem => ({
	id: `copy${n}`,
	image: "",
	itemId: `item${n}`,
	name: `Sacred Chemistry Set: Okami Trail ${n}`,
	quality: "Sacred",
	type: "Chemistry Set",
});

describe("GiftContentsLine", () => {
	test("names every item next to its tile, so missing art still says what it was", () => {
		const items = Array.from({ length: 10 }, (_, i) => item(i));
		const html = renderToStaticMarkup(
			<GiftContentsLine contents={{ items }} />
		);
		for (const it of items) {
			expect(html).toContain(`>${it.name}</span>`);
		}
		expect(html).not.toContain("sr-only");
		expect(html).toContain('aria-label="10 items"');
	});
});
