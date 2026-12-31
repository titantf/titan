/// <reference types="bun" />

// The posts on the first screen of a feed ask for their pictures first (#1459).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";

import { feedPlace, LeadPost } from "@/components/social/lead-post";
import { ItemLink } from "@/components/social/post-items";
import { FeedPostBody } from "@/components/social/post-photos";
import type { FeedPost } from "@/components/social/types";
import {
	type ItemCardProps,
	type ItemSlots,
	type ItemTileProps,
	itemSlots,
	setItemSlots,
} from "@/lib/item-slots";

const siteSlots = itemSlots();
const Tile = ({ priority }: ItemTileProps) => (
	<i>{priority ? "first" : "later"}</i>
);
beforeAll(() => setItemSlots({ Tile } as unknown as ItemSlots));
afterAll(() => setItemSlots(siteSlots));

const tag: ItemCardProps = {
	fn: "",
	href: "/item/7",
	id: "65f0000000000000000000b1",
	image: "images/items/name_tag.png",
	name: "Name Tag",
	quality: "mythic",
	type: "Tag",
};

test("the first four posts are on the first screen", () => {
	expect([0, 1, 3, 4, -1].map(feedPlace)).toEqual([
		"first",
		"screen",
		"screen",
		"below",
		"below",
	]);
});

test("an item on the first screen comes first, one further down does not", () => {
	const item = <ItemLink item={tag} size={96} />;
	for (const place of ["first", "screen"] as const) {
		expect(
			renderToStaticMarkup(<LeadPost value={place}>{item}</LeadPost>)
		).toContain("first");
	}
	expect(renderToStaticMarkup(item)).toContain("later");
});

test("the tile of the first screen comes with the text, not after it", async () => {
	const link = <ItemLink item={tag} size={96} />;
	// The site's tile is long enough for React to send it later, hidden.
	setItemSlots({
		Tile: () => <i title={"x".repeat(600)}>tile</i>,
	} as unknown as ItemSlots);
	const early = async (place: "below" | "screen") => {
		const page = await renderToReadableStream(
			<LeadPost value={place}>{link}</LeadPost>,
			{ progressiveChunkSize: 1 }
		);
		await page.allReady;
		const html = await new Response(page).text();
		expect(html).toContain("<div hidden");
		return html.slice(0, html.indexOf("<div hidden"));
	};
	try {
		expect(await early("screen")).toContain("tile</i>");
		expect(await early("below")).not.toContain("tile</i>");
	} finally {
		setItemSlots({ Tile } as unknown as ItemSlots);
	}
});

test("a photo of the first post loads at once, one of the next post waits", () => {
	const post = {
		html: '<p><img src="https://media.titan.tf/uploads/a/b.webp" alt="A map"></p>',
	} as unknown as FeedPost;
	const body = <FeedPostBody photos={false} post={post} />;
	expect(
		renderToStaticMarkup(<LeadPost value="first">{body}</LeadPost>)
	).toContain('loading="eager"');
	expect(
		renderToStaticMarkup(<LeadPost value="screen">{body}</LeadPost>)
	).toContain('loading="lazy"');
});
