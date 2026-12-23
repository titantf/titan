// Rendering items in a text (#1429): a named item is a card of the item as it
// is now, on posts and in the forum; nobody can write a card by hand.
import { describe, expect, test } from "bun:test";
import { itemToken } from "@hype/contracts/item-mentions";

import { renderForumMarkdown } from "../forum/format";
import { renderContentHtml } from "../social/content-text";
import {
	type LinkedItem,
	linkItems,
	lookupItems,
	NO_ITEMS,
} from "./item-links";
import { NO_LEGACY_MENTIONS } from "./legacy-mentions";
import { NO_MENTIONS } from "./mention-links";

const ID = "5f2b8c1d9e7a4b3c2d1e0f9a";
const hat: LinkedItem = {
	fn: "70FFCF",
	id: ID,
	image: "/assets/items/a hat.png",
	name: "Hat [New] @admin :pog:",
	quality: "Legendary",
	type: "Hat",
};
const OWNER = "6a1b2c3d4e5f6a7b8c9d0e1f";
const STRANGER = "6a1b2c3d4e5f6a7b8c9d0e2a";
const EVIL = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
const items = new Map<string, LinkedItem>([
	[`/shop?item=${ID}`, hat],
	["/items/42", hat],
	["/item/7", { ...hat, name: "Secret Hat", ownerId: OWNER }],
	[
		"/items/66",
		{ ...hat, fn: EVIL, image: EVIL, name: EVIL, quality: EVIL, type: EVIL },
	],
]);
const token = itemToken("Old Hat", { place: "shop", ref: ID });

const post = (message: string, legacyId?: number, authorId?: string) =>
	renderContentHtml(
		{ authorId, legacyId, message },
		{ items, mentions: NO_LEGACY_MENTIONS, players: NO_MENTIONS }
	);
const forum = (md: string, legacy = false, authorId?: string) =>
	renderForumMarkdown(md, { emotes: new Map(), items }, { authorId, legacy });

describe("item cards", () => {
	test("a post shows the item as it is now and opens its shop page", () => {
		const html = post(`got ${token} today`);
		expect(html).toContain(`href="/shop?item=${ID}"`);
		expect(html).toContain('class="item-card"');
		expect(html).toContain('data-quality="Legendary"');
		expect(html).toContain('data-image="/assets/items/a hat.png"');
		expect(html).toContain(`data-item="${ID}"`);
		expect(html).toContain('data-fn="70FFCF"');
		expect(html).toContain(">Hat [New] @admin :pog:</a>");
		expect(html).not.toContain("Old Hat");
		expect(html).not.toContain("title=");
	});

	test("the forum draws the same card", () => {
		const html = forum(`got ${token} today`);
		expect(html).toContain('class="item-card"');
		expect(html).toContain(">Hat [New] @admin :pog:</a>");
	});

	test("an old !item text is a card, in posts and threads", () => {
		for (const html of [post("see !item 42", 7), forum("see !item 42", true)]) {
			expect(html).toContain('href="/items/42"');
			expect(html).toContain('class="item-card"');
		}
	});

	test("an item nobody looked up stays a link with its written name", () => {
		const gone = itemToken("Gone Hat", { place: "catalog", ref: "99" });
		const html = post(gone);
		expect(html).toContain('<a href="/items/99">Gone Hat</a>');
		expect(linkItems("!item 99", NO_ITEMS)).toBe("!item 99");
	});

	test("code keeps the text", () => {
		expect(post("`!item 42`")).toContain("<code>!item 42</code>");
	});

	test("a hand-written title or class makes no card", () => {
		const html = post(
			`[Free](https://example.com "item+${ID}+Legendary+Hat+/x.png")`
		);
		expect(html).not.toContain("item-card");
		expect(html).not.toContain("data-image");
	});

	test("HTML in a written name or in the item itself stays text", () => {
		const written = `#[${EVIL}](/items/99)`;
		const stored = itemToken(EVIL, { place: "catalog", ref: "99" });
		const shown = itemToken("x", { place: "catalog", ref: "66" });
		for (const text of [written, stored, shown]) {
			for (const html of [post(text), forum(text)]) {
				expect(html).not.toContain("<img");
				expect(html).not.toContain("<script");
			}
		}
	});

	test("an address that is no item page makes no card", () => {
		for (const href of ["javascript:alert(1)", "//evil.example/items/42"]) {
			const text = `#[Hat](${href})`;
			for (const html of [post(text), forum(text)]) {
				expect(html).not.toContain("item-card");
				expect(html).not.toContain('href="javascript:');
			}
		}
	});

	test("a copy in a private inventory is a card for its owner's text only", () => {
		const copy = itemToken("Some Hat", { place: "copy", ref: "7" });
		for (const html of [
			post(copy, undefined, OWNER),
			forum(copy, false, OWNER),
		]) {
			expect(html).toContain('class="item-card"');
			expect(html).toContain(">Secret Hat</a>");
		}
		for (const author of [STRANGER, undefined]) {
			for (const html of [
				post(copy, undefined, author),
				forum(copy, false, author),
			]) {
				expect(html).toContain('href="/item/7"');
				expect(html).toContain(">Some Hat</a>");
				expect(html).not.toContain("item-card");
				expect(html).not.toContain("Secret Hat");
			}
		}
	});

	test("a text without items asks the database nothing", async () => {
		expect(await lookupItems(["hello #1 [a](/items/42)"])).toBe(NO_ITEMS);
	});
});
