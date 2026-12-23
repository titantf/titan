/// <reference types="bun" />

// The item tiles under a feed post (#840), as a page without the site's item
// pictures (Titan Desktop) draws them.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PostItems } from "@/components/social/post-items";
import type { SystemEvent } from "@/components/social/types";

const event = (items?: SystemEvent["items"]): SystemEvent => ({
	href: "/casino/lottery",
	icon: "donate",
	items,
	subtitle: "",
	title: "Ana has contributed 9 items",
});

const hat = {
	fn: "",
	href: "/item/7",
	id: "65f0000000000000000000b1",
	image: "https://titan.tf/assets/images/items/hat.png",
	name: "Fancy Hat",
	quality: "rare",
	type: "Hat",
};

describe("PostItems", () => {
	test("nothing for a post without items", () => {
		expect(renderToStaticMarkup(<PostItems event={event()} />)).toBe("");
		const none = event({ list: [], more: 4 });
		expect(renderToStaticMarkup(<PostItems event={none} />)).toBe("");
	});

	test("each tile opens its item in its quality, the rest is a count", () => {
		const html = renderToStaticMarkup(
			<PostItems event={event({ list: [hat, hat], more: 7 })} />
		);
		expect(html.match(/href="\/item\/7"/g)).toHaveLength(2);
		expect(html).toContain('aria-label="Fancy Hat, Rare"');
		expect(html).toContain('data-quality="rare"');
		expect(html).toContain('href="/casino/lottery"');
		expect(html).toContain("+7 more");
		expect(html).toContain("flex-wrap");
	});

	test("no count when every item is shown", () => {
		const html = renderToStaticMarkup(
			<PostItems event={event({ list: [hat], more: 0 })} />
		);
		expect(html).not.toContain("more</a>");
	});
});
