/// <reference types="bun" />

// The items of a trade post on the site (#5071): each opens the shared item
// card, and the rest of the post's card opens the trade.
import { afterAll, beforeAll, expect, test } from "bun:test";

import { TradeCards } from "@/components/social/post-trades";
import type { PostTrade } from "@/components/social/types";
import { itemSlots, setItemSlots } from "@/lib/item-slots";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { CARD_ONLY } from "../preview/hover-press";
import { PostItemTile } from "./post-item-tile";
import { PostTf2Tile } from "./post-tf2-tile";

const CARD = /data-item-hover/g;
const LINK = /<a [^>]*class="ann-trade-link"[^>]*><\/a>/;
const None = () => null;

const siteSlots = itemSlots();
beforeAll(() =>
	setItemSlots({
		Card: None,
		Picker: None,
		Tf2Tile: PostTf2Tile,
		Tile: PostItemTile,
	})
);
afterAll(() => setItemSlots(siteSlots));

const captain = {
	count: 2,
	image: "/assets/tf/icons/backpack/player/items/soldier/soldier_officer.webp",
	look: {
		effect: "Burning Flames",
		notes: ["Quality: Unusual"],
		paint: 0xe7_b5_3b,
	},
	name: "Burning Flames Team Captain",
	tone: "#8650ac",
};
const hat = {
	fn: "",
	href: "/item/7",
	id: "65f0000000000000000000b1",
	image: "https://titan.tf/assets/images/items/hat.png",
	name: "Fancy Hat",
	quality: "rare",
	type: "Hat",
};
const trade = (over: Partial<PostTrade> = {}): PostTrade => ({
	closed: false,
	has: { list: [captain], more: 0 },
	href: "/outpost/1",
	id: "1",
	wants: { list: [{ item: hat, name: hat.name }, captain], more: 0 },
	...over,
});
const draw = (shown: PostTrade) =>
	renderWithSwitches(<TradeCards trades={[shown]} />, allSwitches(true));

test("every item of both sides opens the card, open trade or closed", () => {
	for (const closed of [false, true]) {
		expect(draw(trade({ closed })).match(CARD)).toHaveLength(3);
	}
});

test("a TF2 item is a button that only offers its card", () => {
	const html = draw(trade());
	expect(html).toContain('aria-label="2x Burning Flames Team Captain"');
	expect(html).toContain(CARD_ONLY);
	expect(html).toContain(`src="${captain.image}"`);
	expect(html).toContain("data-unusual");
	expect(html).toContain('data-paint="#e7b53b"');
});

test("the card of the trade stays a link, with no item inside it", () => {
	const html = draw(trade());
	expect(html).toMatch(LINK);
	expect(html).toContain('href="/outpost/1"');
});
