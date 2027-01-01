/// <reference types="bun" />
// Email templates (12 Dec 2026 redesign): subjects, escaping, the footer and
// unsubscribe rules, and the plain-text part of every kind.

import { describe, expect, test } from "bun:test";

import { type EmailKind, KIND_CATEGORY } from "../types";
import { EMAIL_KINDS, EmailDataError, renderEmail } from "./index";
import { EMAIL_SETTINGS_PATH, linkUrl } from "./layout";
import { SAMPLE_CONTEXT, SAMPLE_DATA } from "./samples";

const render = (kind: EmailKind, ctx = SAMPLE_CONTEXT) =>
	renderEmail(kind, SAMPLE_DATA[kind], ctx);

const SUBJECTS: Record<EmailKind, string> = {
	"account-deleted": "Your Titan account was deleted",
	"appeal-result": "Ban appeal #1042: decision",
	"ban-notice": "Your Titan account is banned",
	birthday: "Happy birthday, Sample Player",
	"daily-digest": "Your Titan digest: 9 unread notifications",
	"gift-received": "Another Player sent you a gift on Titan",
	"market-sold": "Sold: Eternal Midnight for $99.00",
	"monthly-recap": "Your November on Titan: 42 h played, Season 1 #87",
	news: "The winter update is here",
	receipt: "Your Titan receipt: Titan+ (1 month)",
	"season-result": "Season 1: you finished #87",
	"sign-in-link": "Your titan.tf sign-in link",
	"ticket-reply": "Ticket #1043: new support reply",
	"titan-birthday": "Titan turns 12",
	"trade-completed": "Another Player accepted your trade",
	"trade-offer": "Another Player sent you a trade offer",
	"two-step-setup": "Your two-step sign-in setup code",
	"verify-address": "Your titan.tf code: 482913",
};

const SIGN_OFFS: Partial<Record<EmailKind, string>> = {
	"account-deleted": "Titan support",
	"appeal-result": "Titan staff",
	"ban-notice": "Titan staff",
	"ticket-reply": "Titan support",
};

const SETUP_CODE = /white-space:nowrap;color:[^"]+">KM7QP-4XTRW</;
const ALL_CAPS_BRAND = /\bTITAN\b(?! \|)/;

describe("email templates", () => {
	test("every kind renders the sample data", () => {
		expect(EMAIL_KINDS).toHaveLength(18);
		for (const kind of EMAIL_KINDS) {
			const mail = render(kind);
			expect(mail.subject).toBe(SUBJECTS[kind]);
			expect(mail.html.startsWith("<!DOCTYPE html>")).toBe(true);
			expect(mail.html).toContain(`<title>${mail.subject}</title>`);
			expect(mail.text.length).toBeGreaterThan(0);
		}
	});

	test("the brand is Titan in copy, never all caps", () => {
		for (const kind of EMAIL_KINDS) {
			const mail = render(kind);
			// Line 1 is the title, set in caps like the html; the sample server
			// name "TITAN | Trade #1" is data, not copy.
			const copy = mail.text.split("\n").slice(1).join("\n");
			expect(copy).not.toMatch(ALL_CAPS_BRAND);
			expect(mail.subject).not.toMatch(ALL_CAPS_BRAND);
		}
	});

	test("greeting and sign-off follow who is writing", () => {
		for (const kind of EMAIL_KINDS) {
			const { text } = render(kind);
			const staff = SIGN_OFFS[kind];
			if (staff) {
				expect(text).toContain("Hi Sample Player,");
				expect(text).toContain(`\n${staff}\n`);
				expect(text).not.toContain("See you on the servers,");
			} else {
				expect(text).toContain("Hey Sample Player,");
				expect(text).toContain("See you on the servers,\nTitan\n");
			}
		}
	});

	test("unsubscribe shows only on mail the player can turn off", () => {
		const url = SAMPLE_CONTEXT.unsubscribeUrl ?? "";
		expect(url).not.toBe("");
		for (const kind of EMAIL_KINDS) {
			const { html, text } = render(kind);
			if (KIND_CATEGORY[kind] === "required") {
				expect(html).not.toContain("Unsubscribe");
				expect(text).not.toContain("Unsubscribe");
				expect(text).toContain("This is a required account email");
			} else {
				expect(html).toContain(">Unsubscribe</a>");
				expect(text).toContain(`Unsubscribe: ${url}`);
				expect(text).toContain("You get this because");
			}
		}
	});

	test("no unsubscribe link without a token, even on opt-out mail", () => {
		const { html, text } = render("news", {
			...SAMPLE_CONTEXT,
			unsubscribeUrl: null,
		});
		expect(html).not.toContain("Unsubscribe");
		expect(text).not.toContain("Unsubscribe");
	});

	test("plain text ends with the footer", () => {
		const settings = `Email settings: ${linkUrl(EMAIL_SETTINGS_PATH)}`;
		for (const kind of EMAIL_KINDS) {
			const lines = render(kind).text.split("\n");
			expect(lines.at(-1)).toBe("");
			expect(lines.at(-2)).toBe("titan.tf");
			// A deleted account has no settings to open.
			if (kind === "account-deleted") {
				expect(lines).not.toContain(settings);
			} else {
				expect(lines.at(-3)).toBe(settings);
			}
			expect(lines).toContain("--");
			const why = lines[lines.indexOf("--") + 1] ?? "";
			expect(why.endsWith(".")).toBe(true);
		}
	});

	test("player text is escaped in html and kept as is in text", () => {
		const evil = `<script>alert("x")</script>`;
		const mail = renderEmail(
			"gift-received",
			{ fromName: evil, items: [`Hat ' & "quote"`] },
			{ ...SAMPLE_CONTEXT, name: `"><img src=x>` }
		);
		expect(mail.html).not.toContain("<script>");
		expect(mail.html).not.toContain("<img src=x>");
		expect(mail.html).toContain("&lt;script&gt;");
		expect(mail.html).toContain("&amp;");
		expect(mail.subject).toBe(`${evil} sent you a gift on Titan`);
		expect(mail.text).toContain(`Hat ' & "quote"`);
	});

	test("news body never passes html through", () => {
		const mail = renderEmail(
			"news",
			{ body: "<b>bold</b>\n\nsecond", title: "Hi <i>there</i>" },
			SAMPLE_CONTEXT
		);
		expect(mail.html).not.toContain("<b>bold</b>");
		expect(mail.html).not.toContain("<i>there</i>");
		expect(mail.html).toContain("&lt;b&gt;bold&lt;/b&gt;");
	});

	test("subjects stay on one line", () => {
		const mail = renderEmail(
			"market-sold",
			{
				itemLabel: "Line\nbreak",
				listingId: "000000000000000000000001",
				priceCents: 100,
			},
			SAMPLE_CONTEXT
		);
		expect(mail.subject).not.toContain("\n");
	});

	test("bad data throws EmailDataError", () => {
		expect(() => renderEmail("receipt", {}, SAMPLE_CONTEXT)).toThrow(
			EmailDataError
		);
	});
});

describe("email copy", () => {
	test("monthly recap compares with last month in plain numbers", () => {
		const { text } = render("monthly-recap");
		expect(text).toContain("Played: 42 h (7 h more than October)");
		expect(text).toContain("XP: 24,500 (3,500 more than October)");
		expect(text).toContain(
			"Credits earned: $482.50 ($81.50 more than October)"
		);
		expect(text).toContain("Most played server: ");
		expect(text).toContain("XP leaderboard, Singapore: #9");
		expect(text).toContain("Numbers cover November in UTC.");
	});

	test("recap without last month or a season leaves those parts out", () => {
		const { previous, season, ...rest } = SAMPLE_DATA["monthly-recap"];
		const mail = renderEmail("monthly-recap", rest, SAMPLE_CONTEXT);
		expect(previous).toBeDefined();
		expect(season).toBeDefined();
		expect(mail.subject).toBe("Your November on Titan: 42 h played");
		expect(mail.text).not.toContain("than October");
		expect(mail.text).not.toContain("SO FAR");
	});

	test("recap: a few seconds more or less is the same time played", () => {
		const played = (before: number) =>
			renderEmail(
				"monthly-recap",
				{
					...SAMPLE_DATA["monthly-recap"],
					playSeconds: 7230,
					previous: {
						creditsEarnedCents: null,
						playSeconds: before,
						xpGained: null,
					},
				},
				SAMPLE_CONTEXT
			).text;
		expect(played(7200)).toContain("Played: 2 h (same as October)");
		expect(played(7140)).toContain("Played: 2 h (1 min more than October)");
	});

	test("the code mail does not call its address confirmed", () => {
		expect(render("verify-address").text).toContain(
			"This is a required account email, sent to the address someone typed in on titan.tf."
		);
		expect(render("sign-in-link").text).toContain(
			"sent to the address you confirmed on titan.tf."
		);
	});

	test("a closed ticket keeps its subject apart from the sentence", () => {
		const { text } = renderEmail(
			"ticket-reply",
			{ closed: true, subject: "Where is my hat?", ticketNumber: 7 },
			SAMPLE_CONTEXT
		);
		expect(text).toContain(
			"Staff answered ticket #7 (Where is my hat?) and closed it."
		);
	});

	test("the news preview ends at a whole word", () => {
		const { html } = renderEmail(
			"news",
			{ body: "winter ".repeat(30), title: "News" },
			SAMPLE_CONTEXT
		);
		expect(html).toContain(`>${"winter ".repeat(17).trim()}\u2026`);
	});

	test("birthday: the hat, and years on Titan only from the first year", () => {
		const base = { hatName: "Candle Cone", year: 2027 };
		const one = renderEmail(
			"birthday",
			{ ...base, yearsOnTitan: 1 },
			SAMPLE_CONTEXT
		);
		expect(one.text).toContain("It's your birthday, so we got you something.");
		expect(one.text).toContain("1 Year on Titan\nThanks for every round.");
		expect(one.text).toContain(
			"Candle Cone (2027) is yours to keep. There's a new one every year."
		);
		expect(one.text).toContain(`Wear it: ${linkUrl("/loadout/website#look")}`);
		expect(one.html).toContain("/email/birthday-hero-2027.png");
		// The hat on the avatar is ONE server-drawn picture (no stacked images).
		expect(one.html).not.toContain("/email/hat-2027.png");
		expect(one.html).toContain(
			'/api/core/email/hat/2027/default.png" width="80" height="106" alt="Candle Cone, the 2027 Titan birthday hat"'
		);
		// No stats: no stat section at all, never zeros.
		expect(one.text).not.toContain("YOUR YEARS IN NUMBERS");
		const first = renderEmail("birthday", base, SAMPLE_CONTEXT);
		expect(first.text).not.toContain("on Titan");
		const three = render("birthday");
		expect(three.text).toContain(
			"3 Years on Titan\nSince November 2023. Thanks for every round."
		);
		expect(three.text).toContain("YOUR YEARS IN NUMBERS");
		expect(three.text).toContain("Hours played: 412 h");
		expect(three.text).toContain("Level: 27 (48,210 XP)");
		expect(three.text).toContain("Most played map: Upward (96 h, 540 rounds)");
		expect(three.text).toContain(
			"You get this because you saved your birthday on titan.tf and recap emails are on."
		);
	});

	test("birthday: only the stats that are known get a tile", () => {
		const mail = renderEmail(
			"birthday",
			{
				hatName: "Candle Cone",
				stats: { hours: 3, kills: null, level: null, roundsWon: 0 },
				year: 2027,
				yearsOnTitan: 0,
			},
			SAMPLE_CONTEXT
		);
		expect(mail.text).toContain("YOUR NUMBERS SO FAR\n\n- Hours played: 3 h");
		for (const gone of ["Level", "Kills", "Rounds won", "Most played map"]) {
			expect(mail.text).not.toContain(gone);
		}
	});

	test("titan birthday: Titan's age from 10 November 2015, and its hat", () => {
		const mail = render("titan-birthday");
		expect(mail.text).toContain(
			"Titan started on November 10, 2015. This week it turns 12, so we made a birthday hat and gave you one."
		);
		expect(mail.text).toContain(
			"12 Years of Titan\nFounded November 10, 2015."
		);
		expect(mail.text).toContain("12 YEARS IN NUMBERS");
		expect(mail.text).toContain("Players: 48,210");
		expect(mail.text).toContain("Hours played: 318,450 h");
		expect(mail.text).toContain("You've been here since November 2023.");
		expect(mail.text).toContain(
			"Founders' Topper (2027) is yours to keep. Every Titan birthday has its own."
		);
		expect(mail.text).toContain(`Wear it: ${linkUrl("/loadout#look")}`);
		expect(mail.html).toContain("/email/titan-birthday-hero-2027.png");
		expect(mail.html).toContain(
			'/api/core/email/titan-hat/2027/default.png" width="80" height="106"'
		);
		expect(mail.html).not.toContain("/email/titan-hat-2027.png");
	});

	test("titan birthday: unknown numbers and join date are left out", () => {
		const mail = renderEmail(
			"titan-birthday",
			{
				hatName: "Sword Crown",
				stats: { countries: 0, hours: null, players: 51_000, rounds: null },
				year: 2028,
			},
			SAMPLE_CONTEXT
		);
		expect(mail.subject).toBe("Titan turns 13");
		expect(mail.text).toContain("13 Years of Titan");
		expect(mail.text).toContain("- Players: 51,000");
		for (const gone of [
			"Countries",
			"Hours played",
			"Rounds played",
			"here since",
		]) {
			expect(mail.text).not.toContain(gone);
		}
		const bare = renderEmail(
			"titan-birthday",
			{ hatName: "Sword Crown", year: 2028 },
			SAMPLE_CONTEXT
		);
		expect(bare.text).not.toContain("IN NUMBERS");
	});

	test("ban notice gives the end date or says it is permanent", () => {
		const timed = render("ban-notice");
		expect(timed.text).toContain("December 14, 2026 at 18:30 (UTC)");
		const forever = renderEmail(
			"ban-notice",
			{ expiresAt: null, reason: "Cheating" },
			SAMPLE_CONTEXT
		);
		expect(forever.text).not.toContain("(UTC)");
		expect(forever.text).toContain("Cheating");
	});

	test("a long offer shows its credits and gems, and says it is not all there", () => {
		const hats = Array.from({ length: 9 }, (_, i) => ({ name: `Hat ${i}` }));
		const { text } = renderEmail(
			"trade-offer",
			{
				...SAMPLE_DATA["trade-offer"],
				asked: [...hats, { amount: 5000, currency: "credits" }],
				offered: [...hats, { amount: 70, currency: "gems" }],
			},
			SAMPLE_CONTEXT
		);
		expect(text).toContain("- Credits: $50.00");
		expect(text).toContain("- Gems: 70");
		expect(text).toContain("And 4 more.");
		expect(text).not.toContain("the whole offer");
		expect(text).toContain("the full list of items is on the site");
		expect(render("trade-offer").text).toContain("Here is the whole offer");
	});

	test("an offer that gives nothing says so; one gem is not plural", () => {
		const offer = (data: object) =>
			renderEmail(
				"trade-offer",
				{ ...SAMPLE_DATA["trade-offer"], ...data },
				SAMPLE_CONTEXT
			);
		const { text } = offer({ offered: [] });
		expect(text).toContain("an offer that gives nothing back");
		expect(text).not.toContain("both sides");
		const gem = offer({ offered: [{ amount: 1, currency: "gems" }] });
		expect(gem.html).toContain("They offer 1 gem. They want");
	});

	test("plain text links a traded item to its page, like the html", () => {
		expect(render("trade-completed").text).toContain(
			`\n  ${linkUrl("/item/18302")}\n`
		);
	});

	test("a sale for items says the items are there", () => {
		const sold = (data: object) =>
			renderEmail(
				"market-sold",
				{
					itemLabel: "Space Warp",
					listingId: "000000000000000000000001",
					priceCents: 0,
					...data,
				},
				SAMPLE_CONTEXT
			).text;
		expect(sold({ itemsReceived: 3 })).toContain(
			"The 3 items you asked for are in your inventory."
		);
		expect(sold({ itemsReceived: 1, priceCents: 200 })).toContain(
			"The item you asked for is in your inventory, and the credits are in your account."
		);
		expect(sold({ itemsReceived: 1 })).toContain(linkUrl("/inventory"));
		expect(sold({ priceCents: 200 })).toContain(linkUrl("/market"));
	});

	test("one player and one round are not plural", () => {
		const season = renderEmail(
			"season-result",
			{ ...SAMPLE_DATA["season-result"], players: 1, rank: 1 },
			SAMPLE_CONTEXT
		);
		expect(season.text).toContain("#1 of 1 player.");
		expect(season.text).not.toContain("1 players");
		const birthday = renderEmail(
			"birthday",
			{
				hatName: "Candle Cone",
				stats: { topMap: { hours: 1, name: "pl_upward", rounds: 1 } },
				year: 2027,
				yearsOnTitan: 1,
			},
			SAMPLE_CONTEXT
		);
		expect(birthday.text).toContain("(1 h, 1 round)");
	});

	test("both emails with a code show it large on its own line", () => {
		const check = render("verify-address");
		const setup = render("two-step-setup");
		expect(check.html).toContain("letter-spacing:10px;color:");
		expect(check.text).toContain("\n    482913\n");
		// Longer, so set smaller: at 40px it was wider than a phone.
		expect(setup.html).toContain("font-size:26px;line-height:32px;");
		expect(setup.html).toMatch(SETUP_CODE);
		expect(setup.text).toContain("\n    KM7QP-4XTRW\n");
	});

	test("a sign-in link names the page to go back to", () => {
		const token = "a".repeat(48);
		const link = (data: object) =>
			renderEmail("sign-in-link", { token, ...data }, SAMPLE_CONTEXT).text;
		expect(link({})).toContain(linkUrl(`/login/link#t=${token}`));
		expect(link({})).not.toContain("&to=");
		expect(link({ returnTo: "/shop?sort=new" })).toContain(
			linkUrl(`/login/link#t=${token}&to=%2Fshop%3Fsort%3Dnew`)
		);
	});
});
