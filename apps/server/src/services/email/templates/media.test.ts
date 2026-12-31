/// <reference types="bun" />
// Round 2 email frame and picture blocks (Shared/design/titan-emails-1212.md):
// bgcolor attributes, the hero slot, item rows, footer reasons and the
// per-email objects (receipt art, trade groups, sale numbers, rank hero,
// ticket quote, news image).
import { describe, expect, test } from "bun:test";

import type { EmailKind } from "../types";
import { stats } from "./blocks";
import { renderEmail } from "./index";
import { items, mix } from "./media";
import { SAMPLE_CONTEXT, SAMPLE_DATA } from "./samples";
import { mailImageUrl } from "./tokens";

/** Phone CSS that would stack the tile pairs into one column. */
const NARROW_COLUMN_CSS = /\.t-col\{|\.t-colempty\{/;

/** A table cell with nothing in it. */
const EMPTY_CELL = /<td[^>]*>\s*<\/td>/;

/** CSS layout that mail clients drop. */
const CSS_LAYOUT =
	/position:|float:|display:\s*(?:inline-)?(?:flex|grid)|[;" ]gap:/;

/** The dark logo, hidden inline until dark mode. */
const DARK_LOGO =
	/class="t-dark-only" src="[^"]+" width="116" height="41" alt="titan.tf" style="display:none;mso-hide:all;/;

/** A panel with the old 16 or 20 px radius. */
const OLD_PANEL_RADIUS = /border-radius:(?:16|20)px;padding/;

/** The bare hat art, sent next to the avatar. */
const LOOSE_HAT_ART = /\/email\/hat-\d{4}\.png/;

/** The button of a trade offer: the received offers, with no old query. */
const REVIEW_LINK = /Review the offer: \S+\/trading(?![\w/?])/;

/** The news picture as Outlook gets it: 520 wide, in its own conditional. */
const OUTLOOK_HERO =
	/<!--\[if mso\]><img src="[^"]+" width="520" height="260" alt="The winter map"[^>]*><!\[endif\]-->/;

/** What only Outlook on Windows reads. */
const OUTLOOK_ONLY = /<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g;

const render = (kind: EmailKind, data = SAMPLE_DATA[kind]) =>
	renderEmail(kind, data, SAMPLE_CONTEXT);

describe("email frame, round 2", () => {
	test("page tables and the button carry bgcolor for Gmail's dark mode", () => {
		const { html } = render("receipt");
		expect(html).toContain('<body class="t-page" bgcolor="#ffffff"');
		expect(html).toContain('class="t-page" bgcolor="#ffffff"');
		expect(html).toContain('class="t-btn" align="center" bgcolor="#4bdeff"');
	});

	test("each kind says its own footer reason", () => {
		const why = (kind: EmailKind) => {
			const lines = render(kind).text.split("\n");
			return lines[lines.indexOf("--") + 1];
		};
		expect(why("monthly-recap")).toBe(
			"You get this because recap emails are on."
		);
		expect(why("season-result")).toBe(
			"You get this because recap emails are on."
		);
		for (const kind of [
			"gift-received",
			"market-sold",
			"ticket-reply",
			"trade-completed",
			"trade-offer",
		] as const) {
			expect(why(kind)).toBe(
				"You get this because account activity emails are on."
			);
		}
		expect(why("receipt")).toContain("This is a required account email");
	});

	test("mail pictures are PNG, JPG or GIF on https or a site path", () => {
		expect(mailImageUrl("/email/hat-2026.png")).toEndWith(
			"/email/hat-2026.png"
		);
		expect(mailImageUrl("https://cdn.example.test/a.jpg?v=2")).toBe(
			"https://cdn.example.test/a.jpg?v=2"
		);
		expect(mailImageUrl("https://cdn.example.test/a.webp")).toBeNull();
		expect(mailImageUrl("https://cdn.example.test/a.svg")).toBeNull();
		expect(mailImageUrl("http://cdn.example.test/a.png")).toBeNull();
		expect(mailImageUrl("javascript:alert(1)//.png")).toBeNull();
		expect(mailImageUrl("")).toBeNull();
	});

	test("the site's own WebP pictures are sent as their PNG copy", () => {
		expect(mailImageUrl("/art/items/juggernaut-disc.webp")).toEndWith(
			"/img/mail/art/items/juggernaut-disc.png"
		);
		expect(mailImageUrl("/wardrobe/pose-1.webp?v=2")).toEndWith(
			"/img/mail/wardrobe/pose-1.png?v=2"
		);
		const avatar = `looks/${"a1".repeat(16)}/red-wall`;
		expect(mailImageUrl(`https://media.titan.tf/${avatar}.webp`)).toEndWith(
			`/img/mail/media/${avatar}.png`
		);
		const [panel] = items([
			{ imageUrl: "/art/items/juggernaut-disc.webp", name: "Disc" },
			{ imageUrl: "/assets/images/items/anomaly.png", name: "Anomaly" },
		]);
		expect(panel?.html.match(/<img /g)).toHaveLength(2);
	});

	test("item rows: six shown, the rest counted; no icon, no tile", () => {
		const rows = Array.from({ length: 8 }, (_, i) => ({
			imageUrl: i === 0 ? null : `/assets/images/items/item-${i}.png`,
			name: `Item ${i}`,
			quality: "Unusual",
		}));
		const blocks = items(rows);
		expect(blocks).toHaveLength(2);
		const [panel, more] = blocks;
		expect(panel?.text.split("\n")).toHaveLength(6);
		expect(more?.text).toBe("And 2 more.");
		// Unusual #8650ac mixed 20% into the surface #f1f4f7.
		expect(panel?.html).toContain(`bgcolor="${mix("#8650ac", "#f1f4f7")}"`);
		expect(panel?.html.match(/<img /g)).toHaveLength(5);
		expect(panel?.html).toContain("Item 0");
	});
});

describe("emails show the thing, round 2", () => {
	test("receipt: the card art, the amount big, the real order id", () => {
		const { html, text } = render("receipt");
		expect(html).toContain("/art/brand-cards/titan-plus-pass.png");
		expect(text).toContain("Order: a4c1e7d2-5b8f-4e3a-9c61-2f0d8b7e4a19");
		const plain = render("receipt", {
			...SAMPLE_DATA.receipt,
			productArt: null,
		});
		expect(plain.html).not.toContain("/art/brand-cards/");
		expect(() =>
			render("receipt", { ...SAMPLE_DATA.receipt, productArt: "../x" })
		).toThrow();
	});

	test("receipt: delivered or waiting for staff, and where it is listed (#5946)", () => {
		const delivered = render("receipt").text;
		expect(delivered).toContain("is delivered and ready to go");
		expect(delivered).toContain("/billing");
		expect(delivered).not.toContain("/orders");
		const waiting = render("receipt", {
			...SAMPLE_DATA.receipt,
			productArt: null,
			productName: "2 TF2 keys",
			waitsForStaff: true,
		}).text;
		expect(waiting).toContain("Staff will now send you the items");
		expect(waiting).not.toContain("delivered");
		expect(waiting).toContain("/orders");
	});

	test("gift: the sender's avatar and the items with icons", () => {
		const { html, text } = render("gift-received");
		expect(text).toContain("From Another Player");
		expect(html).toContain("avatars.steamstatic.com");
		expect(html).toContain("/assets/images/items/consumables/anomaly.png");
		expect(text).toContain("- Anomaly (Legendary)");
	});

	test("trade: what was given and got, currency with its icon", () => {
		const { html, text } = render("trade-completed");
		expect(text).toContain("YOU GAVE");
		expect(text).toContain("YOU GOT");
		expect(text).toContain("- Credits: $15.00");
		expect(text).toContain("- Quest Alter (Legendary)");
		expect(html).toContain("/email/credits.png");
	});

	test("trade: the partner, item pages, dates and an inbox summary", () => {
		const { html, text } = render("trade-completed");
		expect(text).toContain("With Another Player (");
		expect(text).toContain("/u/76561197960287930)");
		expect(text).toContain("Trade offer #2CE394");
		expect(html).toContain('/item/18302"');
		expect(html).toContain(
			'width="48" height="48" alt="" style="display:block;width:48px;height:48px;border:0;border-radius:24px;"'
		);
		expect(text).toContain("- Offer sent: December 10, 2026");
		expect(text).toContain("- Accepted: December 11, 2026");
		expect(text.indexOf("YOU GOT")).toBeLessThan(text.indexOf("YOU GAVE"));
		expect(html).toContain(
			"You got Quest Alter. You gave Trading Card Series 1: Engineer and $15.00 in credits."
		);
		expect(text).toContain("Open your inventory");
	});

	test("trade: a copy shows its level and its Unusual effect", () => {
		const { html, text } = render("trade-completed", {
			...SAMPLE_DATA["trade-completed"],
			got: [
				{
					detail: "Level 42 Title, Unusual Effect: Dancing Lights",
					imageUrl: null,
					name: "Unusual Founder",
					quality: "Legendary",
				},
			],
		});
		const facts = "Legendary, Level 42 Title, Unusual Effect: Dancing Lights";
		expect(text).toContain(`- Unusual Founder (${facts})`);
		expect(html).toContain(facts);
	});

	test("trade: only credits back sends the player to their trade history", () => {
		const { text } = render("trade-completed", {
			...SAMPLE_DATA["trade-completed"],
			got: [{ amount: 900, currency: "credits" }],
		});
		expect(text).toContain("See your trade history");
		expect(text).not.toContain("Open your inventory");
	});

	test("trade: an older row without the new fields still renders", () => {
		const { html, text } = render("trade-completed", {
			gave: [{ amount: 1500, currency: "credits" }],
			got: [{ imageUrl: null, name: "Quest Alter", quality: null }],
			offerId: "6b17c15ec0fdef37b62ce394",
			partnerName: "Another Player",
		});
		expect(text).toContain("With Another Player");
		expect(text).not.toContain("Trade offer #");
		expect(text).not.toContain("Offer sent");
		expect(html).not.toContain("/item/");
		expect(html).not.toContain("/u/");
	});

	test("trade offer: both sides, the sender, when it expires", () => {
		const { html, subject, text } = render("trade-offer");
		expect(subject).toBe("Another Player sent you a trade offer");
		expect(text).toContain("From Another Player (");
		expect(text).toContain("THEY OFFER");
		expect(text).toContain("THEY WANT");
		expect(text).toContain("- Quest Alter (Legendary)");
		expect(text).toContain("- Gems: 250");
		expect(text).toContain("- Space Warp (Epic)");
		expect(text).toContain("- Expires: December 24, 2026");
		expect(text).toMatch(REVIEW_LINK);
		expect(html).toContain("/email/gems.png");
		expect(html).toContain(
			"They offer Quest Alter and 250 gems. They want Trading Card Series 1: Engineer and 1 more item."
		);
	});

	test("trade offer: asking for nothing says so", () => {
		const { html, text } = render("trade-offer", {
			...SAMPLE_DATA["trade-offer"],
			asked: [],
		});
		expect(text).toContain("sent you an offer that asks for nothing back");
		expect(text).not.toContain("THEY WANT");
		expect(html).toContain(
			"They offer Quest Alter and 250 gems, and want nothing back."
		);
	});

	test("market sale: price, fee, what the seller got and when", () => {
		const { text } = render("market-sold");
		expect(text).toContain("Sold for: $99.00");
		expect(text).toContain("- Price: $99.00");
		expect(text).toContain("- Fee: $2.50");
		expect(text).toContain("- You got: $96.50 in credits");
		expect(text).toContain("- Sold on: December 11, 2026");
		const traded = render("market-sold", {
			...SAMPLE_DATA["market-sold"],
			feeCents: 0,
			netCents: 0,
			priceCents: 0,
		});
		expect(traded.text).not.toContain("Price");
		expect(traded.text).not.toContain("$0.00");
	});

	test("season result: the rank hero, no players tile", () => {
		const { html, text } = render("season-result");
		expect(text).toContain("#87 of 2,380 players");
		expect(html).toContain("font-size:64px;line-height:64px");
		expect(text).not.toContain("- Players:");
	});

	test("monthly recap: the credits icon in front of credits earned", () => {
		expect(render("monthly-recap").html).toContain("/email/credits.png");
	});

	test("ticket reply: the reply quoted and signed", () => {
		const { text } = render("ticket-reply");
		expect(text).toContain('"Thanks for the trade ID.');
		expect(text).toContain("- Titan staff");
		const bare = render("ticket-reply", {
			subject: "x",
			ticketNumber: 7,
		});
		expect(bare.text).not.toContain('"');
	});

	test("news: a hero only when staff attached an image", () => {
		expect(render("news").html).not.toContain('width="600" height=');
		const { html } = render("news", {
			...SAMPLE_DATA.news,
			image: {
				alt: "The winter map",
				height: 800,
				url: "https://cdn.example.test/winter.jpg",
				width: 1600,
			},
		});
		expect(html).toContain('width="600" height="300" alt="The winter map"');
		const svg = render("news", {
			...SAMPLE_DATA.news,
			image: { alt: "x", height: 1, url: "/x.svg", width: 1 },
		});
		expect(svg.html).not.toContain("/x.svg");
	});
});

describe("Outlook on Windows and Outlook.com", () => {
	const KINDS = Object.keys(SAMPLE_DATA) as EmailKind[];

	test("every kind: a 600 px frame, a font it has, and closed conditionals", () => {
		for (const kind of KINDS) {
			const { html } = render(kind);
			const open = html.indexOf(
				'<!--[if mso]><table role="presentation" width="600"'
			);
			const close = html.indexOf("<!--[if mso]></td></tr></table><![endif]-->");
			expect(open).toBeGreaterThan(html.indexOf("<body"));
			expect(close).toBeGreaterThan(open);
			expect(html).toContain("font-family:Arial,sans-serif !important;");
			expect(html.match(/<!\[endif\]-->/g)?.length).toBe(
				html.match(/<!--\[if /g)?.length
			);
		}
	});

	test("the button is as tall as elsewhere", () => {
		expect(render("receipt").html).toContain("mso-padding-alt:15px 26px;");
	});

	test("the news picture fits the column, and shows once", () => {
		const { html } = render("news", {
			...SAMPLE_DATA.news,
			image: {
				alt: "The winter map",
				height: 800,
				url: "https://cdn.example.test/winter.jpg",
				width: 1600,
			},
		});
		expect(html).toMatch(OUTLOOK_HERO);
		// What is left for every other client: one picture.
		const others = html.replace(OUTLOOK_ONLY, "");
		expect(others.match(/winter\.jpg/g)).toHaveLength(1);
	});

	test("the white logo on the dark page Outlook.com makes", () => {
		expect(render("receipt").html).toContain(
			"[data-ogsc] .t-dark-only{display:inline-block !important;}"
		);
	});

	test("a long name without spaces breaks inside a phone's width", () => {
		expect(render("gift-received").html).toContain("word-break:break-word;");
	});
});

describe("stat grid and shared shell, round 4", () => {
	const KINDS = Object.keys(SAMPLE_DATA) as EmailKind[];
	const tiles = [
		{ label: "A", value: "1" },
		{ label: "B", value: "2" },
		{ label: "C", value: "3" },
	];

	test("stat tiles keep a gutter: 48% + 4% + 48%, then a 20 px row", () => {
		const { html } = render("monthly-recap");
		expect(html).not.toContain('width="50%"');
		const grid = html.slice(html.indexOf('class="t-grid"'));
		const row = grid.slice(0, grid.indexOf('class="t-gaprow"'));
		expect(row.match(/class="t-surface t-statcell" width="48%"/g)).toHaveLength(
			2
		);
		expect(row).toContain('<td class="t-gut" width="4%" style="width:4%;');
		expect(grid).toContain('<td class="t-gaprow" height="20"');
	});

	test("on phones a pair stacks, with the same 14 px between every tile", () => {
		const { html } = render("birthday");
		expect(html).toContain(".t-gaprow{height:14px !important;}");
		expect(html).toContain(
			".t-pair>tbody>tr>.t-gut{display:block !important;width:100% !important;height:14px !important;}"
		);
		expect(html).toContain(".t-pair>tbody>tr>.t-statcell{display:block");
		expect(html).not.toMatch(NARROW_COLUMN_CSS);
		// Only pairs stack: a wide tile's row has no t-pair.
		const { html: odd } = stats(tiles);
		expect(odd.match(/ class="t-pair"/g)).toHaveLength(1);
	});

	test("an odd count leads with one wide tile and leaves no empty cell", () => {
		const { html } = stats(tiles);
		expect(html.match(/class="t-surface t-statcell"/g)).toHaveLength(3);
		expect(html.match(/t-statcell" width="100%"/g)).toHaveLength(1);
		expect(html.match(/t-statcell" width="48%"/g)).toHaveLength(2);
		expect(html).not.toMatch(EMPTY_CELL);
	});

	test("no email lays anything out with CSS positioning, flex, grid or gap", () => {
		for (const kind of KINDS) {
			const { html } = render(kind);
			expect(html).not.toMatch(CSS_LAYOUT);
		}
	});

	test("one shell: dark logo hidden inline, panels share radius 14, no em dashes", () => {
		for (const kind of KINDS) {
			const { html, text } = render(kind);
			expect(html).toMatch(DARK_LOGO);
			expect(html).not.toMatch(OLD_PANEL_RADIUS);
			for (const dash of ["&mdash;", "—", "&#8212;"]) {
				expect(html).not.toContain(dash);
				expect(text).not.toContain(dash);
			}
		}
	});

	test("the birthday hat sits on the avatar as one picture", () => {
		const { html } = render("birthday");
		const pictures = html.match(
			/\/api\/core\/email\/hat\/\d{4}\/[0-9a-z]+\.png/g
		);
		expect(pictures).toEqual(["/api/core/email/hat/2026/default.png"]);
		expect(html).not.toMatch(LOOSE_HAT_ART);
	});
});
