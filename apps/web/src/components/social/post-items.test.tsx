/// <reference types="bun" />

// The item of a feed post (#840, #1708) in its banner and of a text (#1429), as
// a page without the site's item pictures (Titan Desktop) draws them.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { TextCard } from "@/components/items/text-card";
import { AnnouncementBanner } from "@/components/social/announcement";
import { announcementStyle } from "@/components/social/announcement-kinds";
import { ItemLink, MoreItems, moreItems } from "@/components/social/post-items";
import type {
	FeedPost,
	PostTrade,
	SystemEvent,
} from "@/components/social/types";
import { type ItemCardProps, itemSlots, setItemSlots } from "@/lib/item-slots";

// A test before this one in the same run may have loaded the site's tile.
const siteSlots = itemSlots();
beforeAll(() => setItemSlots(null));
afterAll(() => setItemSlots(siteSlots));

const event = (items?: SystemEvent["items"], subtitle = ""): SystemEvent => ({
	href: "/drops",
	icon: "donate",
	items,
	subtitle,
	title: "Ana kept 2 rare weapons",
});

const hat: ItemCardProps = {
	fn: "",
	href: "/item/7",
	id: "65f0000000000000000000b1",
	image: "https://titan.tf/assets/images/items/hat.png",
	name: "Fancy Hat",
	quality: "rare",
	type: "Hat",
};

const link = (item: ItemCardProps) =>
	renderToStaticMarkup(<ItemLink item={item} size={52} />);

const banner = (kind: string, shown: SystemEvent) => {
	const post = { author: null, event: shown, kind } as unknown as FeedPost;
	const style = announcementStyle(post);
	return style
		? renderToStaticMarkup(<AnnouncementBanner post={post} style={style} />)
		: "";
};

describe("the picture of a banner (#1459)", () => {
	test("is a copy of its size: one for phones, one for sharp screens", () => {
		const url = "https://media.titan.tf/maps/pl_upward/0a1b/a-9f.webp";
		const html = banner("screenshot_shared", { ...event(), banner: url });
		const at = (width: number) =>
			`/img/v1/${width}/media/maps/pl_upward/0a1b/a-9f.webp.webp`;
		expect(html).toContain(`--pic:url(&quot;${at(1024)}&quot;)`);
		expect(html).toContain(`--pic-2x:url(&quot;${at(1536)}&quot;)`);
		expect(html).not.toContain(url);
	});
});

describe("ItemLink", () => {
	test("opens its item, in its quality", () => {
		const html = link(hat);
		expect(html).toContain('href="/item/7"');
		expect(html).toContain('aria-label="Fancy Hat, Rare"');
		expect(html).toContain('data-quality="rare"');
	});

	test("several of one item show how many", () => {
		const html = link({ ...hat, count: 3 });
		expect(html).toContain('aria-label="3x Fancy Hat, Rare"');
		expect(html).toContain("x3</span>");
	});

	test("a copy's effect and wear are named and marked", () => {
		const html = link({
			...hat,
			unusual: { id: 13, name: "Burning Flames" },
			wear: { left: 200, max: 400, name: "Field-Tested", percent: 50 },
		});
		expect(html).toContain(
			'aria-label="Unusual Fancy Hat, Rare, Unusual Effect: Burning Flames, Field-Tested, 200 of 400"'
		);
		expect(html).toContain('data-unusual=""');
		expect(html).toContain('role="meter"');
	});

	test("a copy's level, gift and shown title level are named", () => {
		const html = link({
			...hat,
			gift: {
				at: "2026-12-20T12:00:00.000Z",
				giver: { avatar: "", name: "Dana", nameColor: "", steamId: null },
				kind: "gift",
				via: null,
			},
			level: 42,
			styles: { level: 5, offered: ["level"], picked: ["level"] },
		});
		expect(html).toContain(
			'aria-label="Fancy Hat Lv 5, Rare, Level 42, Gifted by Dana"'
		);
		expect(html).toContain('title="Gifted by Dana · Dec 20, 2026"');
	});
});

describe("an item card in a text", () => {
	const card = (item: ItemCardProps) =>
		renderToStaticMarkup(<TextCard item={item} />);

	test("has the plain tile, the name and the kind", () => {
		const html = card(hat);
		expect(html).toContain('aria-label="Fancy Hat, Rare · Hat"');
		expect(html).toContain('class="item-card"');
		expect(html).toContain('href="/item/7"');
		expect(html).toContain('data-quality="rare"');
	});

	test("says what the copy has besides its item", () => {
		const html = card({
			...hat,
			level: 42,
			unusual: { id: 13, name: "Burning Flames" },
		});
		expect(html).toContain(">Unusual Fancy Hat</span>");
		expect(html).toContain(">Rare · Level 42 Hat</span>");
		expect(html).toContain('data-unusual=""');
		expect(html).toContain(">Unusual Effect: Burning Flames</span>");
	});
});

describe("the other items", () => {
	test("count every copy and those the server did not send", () => {
		const items = { list: [hat, { ...hat, count: 3 }], more: 4 };
		expect(moreItems(event(items))).toBe(7);
		const html = renderToStaticMarkup(<MoreItems event={event(items)} />);
		expect(html).toContain("+7 more");
		expect(html).toContain('aria-haspopup="dialog"');
	});

	test("no count when the one item is shown", () => {
		const one = event({ list: [hat], more: 0 });
		expect(renderToStaticMarkup(<MoreItems event={one} />)).toBe("");
		expect(renderToStaticMarkup(<MoreItems event={event()} />)).toBe("");
	});
});

describe("AnnouncementBanner", () => {
	const items = { list: [hat, { ...hat, name: "Old Hat" }], more: 0 };

	test("the best item takes the place of the drawing", () => {
		for (const kind of ["weapon_kept", "rare_drop"]) {
			const html = banner(kind, event(items));
			expect(html).toContain("data-item");
			expect(html).toContain('class="ann-item"');
			expect(html).not.toContain("ann-art");
			expect(html).toContain('href="/item/7"');
			expect(html).toContain("+1 more");
		}
	});

	test("its name stands in for a line the server left empty", () => {
		expect(banner("weapon_kept", event(items))).toContain("Fancy Hat <");
		const said = banner("weapon_kept", event(items, "Taken from a giant."));
		expect(said).toContain("Taken from a giant.");
		expect(said).not.toContain("Fancy Hat <");
	});

	test("a line that names the items gets no second count", () => {
		const cap = { ...hat, name: "Team Captain" };
		const old = { ...hat, count: 2, name: "Old Hat" };
		const seven = { list: [hat, cap, old], more: 3 };
		const line = "Fancy Hat (Atomic), Team Captain (Sunbeams) and 5 more.";
		const html = banner("unusual_drop", event(seven, line));
		expect(html).toContain("Show all 7");
		expect(html).not.toContain("+6 more");
		const best = banner("unusual_drop", event(seven, "Fancy Hat (Atomic)."));
		expect(best).toContain("+6 more");
	});

	test("a post without items keeps its drawing", () => {
		const html = banner("weapon_kept", event());
		expect(html).toContain("ann-art");
		expect(html).not.toContain("data-item");
	});
});

describe("the cards of a trade post", () => {
	const side = (name: string) => ({ list: [{ name }], more: 2 });
	const trade = (over: Partial<PostTrade> = {}): PostTrade => ({
		closed: false,
		has: { list: [{ item: hat, name: hat.name }], more: 0 },
		href: "/market/posts/1",
		id: "1",
		wants: side("20 gems"),
		...over,
	});
	const cards = (...trades: PostTrade[]) =>
		banner("trade_posted", { ...event(), trades });

	test("show what the trader has and wants, and open the trade", () => {
		const html = cards(trade());
		expect(html).toContain('href="/market/posts/1"');
		expect(html).toContain('aria-label="Fancy Hat, Rare"');
		expect(html).toContain("20 gems</span>");
		expect(html).toContain("+2</span>");
		expect(html).toContain("ann-action");
	});

	test("a TF2 item is a plain picture without the site's tile", () => {
		const medal = { image: hat.image, name: "Strange Medal" };
		const html = cards(trade({ wants: { list: [medal], more: 0 } }));
		expect(html).toContain('class="item-frame ann-trade-tf2"');
		expect(html).toContain('alt="Strange Medal"');
	});

	test("say so when it is closed or gone", () => {
		const html = cards(trade({ closed: true }));
		expect(html).toContain(">Closed</span>");
		expect(html).not.toContain("ann-action");
		const none = { list: [], more: 0 };
		expect(cards(trade({ closed: true, has: none, wants: none }))).toContain(
			"This trade is closed."
		);
	});
});
