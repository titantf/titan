// Feed cards of legacy system posts, one block per kind. Payloads come from
// real `post` messages through the shared parser, plus the names and values
// the importer looks up in other imported tables (packages/migrate
// post-payload-refs.ts). Every card must read as a whole sentence with real
// data: no "0th", no "$0", no blank game mode, no "#" without a number.
// Made-up Steam3 ids: [U:1:12345] and [U:1:67890]. No database needed.
import { describe, expect, test } from "bun:test";
import type { PostKind } from "@hype/db";

import { describeSystemPost, parseLegacyPostPayload } from "./system-posts";

const ctx = { postId: "65f0000000000000000000a1" };

/** Parse a stored legacy message and add the importer's lookups. */
function card(
	kind: PostKind,
	message: string,
	lookups: Record<string, unknown> = {},
	actorName?: string
) {
	const payload = { ...parseLegacyPostPayload(kind, message), ...lookups };
	const out = describeSystemPost(kind, payload, { ...ctx, actorName });
	if (!out) {
		throw new Error(`no card for ${kind}`);
	}
	return out;
}

const SYSTEM_KINDS: PostKind[] = [
	"lfg",
	"daily_raid",
	"safe_new",
	"safe_unlocked",
	"safe_exploded",
	"safe_status",
	"lottery_status",
	"lottery_winner",
	"blog",
	"patch",
	"giveaway",
	"marriage",
	"mystery_box",
	"plus_donation",
	"lottery_contribution",
	"community_challenge_started",
	"community_challenge_completed",
	"community_challenge_overtime",
];

/** Text a card must never show: "0th", "$0", "#" without a number, a missing value, loose spaces. */
const NEVER = [
	/\b0th\b/,
	/\$0(?![.\d])/,
	/#(?!\d)/,
	/undefined|null|NaN/,
	/ {2}| [.,!]|^ | $/,
];

function expectWhole(text: string) {
	for (const re of NEVER) {
		expect(text).not.toMatch(re);
	}
}

test("a founded guild: founder, tag and name, and its page", () => {
	const out = describeSystemPost(
		"guild_founded",
		{ name: "Night Owls", tag: "OWL" },
		{ ...ctx, actorName: "Ann" }
	);
	expect(out).toMatchObject({
		href: "/guilds/OWL",
		subtitle: "[OWL] Night Owls",
		title: "Ann founded a new guild",
	});
});

test("Secret Santa opened: the year and the page", () => {
	const out = describeSystemPost("secret_santa", { year: 2027 }, ctx);
	expect(out).toMatchObject({
		href: "/secret-santa",
		icon: "gift",
		title: "Secret Santa 2027 is open",
	});
	expect(out?.subtitle).not.toContain("—");
});

describe("describeSystemPost on legacy posts", () => {
	test("type 1 lfg", () => {
		const out = card("lfg", "Jun\\'s Cult////Anyone.////32////10", {}, "Jun");
		expect(out.title).toBe("Jun is looking for 32 players to join their party");
		expect(out.subtitle).toBe("Jun's Cult Party");
	});

	test("a party with something to play links to it", () => {
		const out = describeSystemPost(
			"lfg",
			{ partyName: "Badwater", playersNeeded: 1, target: "map:pl_badwater" },
			{ ...ctx, actorName: "Jun" }
		);
		expect(out).toMatchObject({
			href: "/servers?join=map%3Apl_badwater",
			subtitle: "Badwater",
			title: "Jun is looking for 1 player to join their party",
		});
	});

	test("type 2 daily_raid", () => {
		expect(card("daily_raid", "MvM x1000").subtitle).toBe(
			"Play on MvM x1000 servers for a boost in gems and experience points!"
		);
		expect(card("daily_raid", "").subtitle).toBe(
			"Play for a boost in gems and experience points!"
		);
	});

	test("type 3 safe_new", () => {
		expect(card("safe_new", "62").title).toBe("A new safe has arrived!");
	});

	test("type 4 safe_unlocked, with and without the safe's values", () => {
		const full = card("safe_unlocked", "61", {
			code: "42",
			potCents: 2_283_100,
			winnerName: "Lecubon",
		});
		expect(full.title).toBe("The 61st safe was unlocked by Lecubon");
		expect(full.subtitle).toBe("Code 0042 · Pot $22,831");
		expect(
			card("safe_unlocked", "61", {
				bonusCents: 500_000,
				potCents: 2_283_100,
			}).subtitle
		).toBe("Pot $22,831 · Bonus $5,000");
		const bare = card("safe_unlocked", "61");
		expect(bare.title).toBe("The 61st safe was unlocked");
		expect(bare.subtitle).toBe("The safe has been cracked.");
	});

	test("type 5 safe_exploded", () => {
		expect(card("safe_exploded", "134").title).toBe(
			"The 134th safe has exploded!"
		);
		expect(card("safe_exploded", "").title).toBe("A safe has exploded!");
	});

	test("type 6 safe_status", () => {
		const out = card("safe_status", "1////31640////337");
		expect(out.title).toBe("The 1st safe currently has $31,640");
		expect(out.subtitle).toBe("with a total of 337 unlock attempts.");
		expect(card("safe_status", "1////31640////1").subtitle).toBe(
			"with a total of 1 unlock attempt."
		);
		expect(card("safe_status", "135////22831////0").subtitle).toBe(
			"No unlock attempts yet."
		);
		expect(
			card("safe_status", "1////31640////337", { bonusCents: 500_000 }).subtitle
		).toBe("with a total of 337 unlock attempts and a bonus of $5,000");
		expect(
			card("safe_status", "1////31640////0", { bonusCents: 500_000 }).subtitle
		).toBe("with a bonus of $5,000");
		expect(card("safe_status", "135////0////0").title).toBe(
			"The 135th safe is waiting to be cracked"
		);
	});

	test("type 7 lottery_status", () => {
		const out = card("lottery_status", "1////111821.86////837");
		expect(out.title).toBe("Lottery #1 currently has $111,821.86");
		expect(out.subtitle).toBe("with a total of 837 tickets.");
		expect(card("lottery_status", "1////5////1").subtitle).toBe(
			"with a total of 1 ticket."
		);
		const empty = card("lottery_status", "275////0////0");
		expect(empty.title).toBe("Lottery #275 is open");
		expect(empty.subtitle).toBe("No tickets have been bought yet.");
		expect(card("lottery_status", "////5////1").title).toBe(
			"The lottery currently has $5"
		);
	});

	test("type 8 lottery_winner", () => {
		const named = card(
			"lottery_winner",
			"Lecubon////141556.38999999998////1////446"
		);
		expect(named.title).toBe("Lecubon has won $141,556.39 from Lottery #1");
		expect(named.subtitle).toBe("with ticket number 446!");
		const steam = card("lottery_winner", "[U:1:12345]////12.5////42////7", {
			winnerName: "Karma",
		});
		expect(steam.title).toBe("Karma has won $12.5 from Lottery #42");
		const unknown = card("lottery_winner", "4////141556.38999999998////1////4");
		expect(unknown.title).toBe("Someone has won $141,556.39 from Lottery #1");
		const nobody = card("lottery_winner", "0////0////274////0");
		expect(nobody.title).toBe("Nobody has won Lottery 274.");
		expect(nobody.subtitle).toBe("The lottery pool was empty.");
		expect(card("lottery_winner", "0////12.5////42////0").title).toBe(
			"Nobody has won Lottery 42 that is worth $12.5!"
		);
	});

	test("types 9 and 10 blog and patch", () => {
		const blog = describeSystemPost(
			"blog",
			parseLegacyPostPayload("blog", "75"),
			{ ...ctx, blog: { banner: "b.png", id: "x", title: "Hello" } }
		);
		expect(blog?.subtitle).toBe("Hello");
		expect(card("patch", "126").href).toBe("/updates");
	});

	test("type 11 giveaway", () => {
		const out = card("giveaway", "136", { hostName: "Jun", title: "Keys" });
		expect(out.title).toBe("Jun is hosting a new giveaway");
		expect(out.href).toBe("/casino/giveaways/136");
		expect(card("giveaway", "136", {}, "Ann").title).toBe(
			"Ann is hosting a new giveaway"
		);
	});

	test("type 12 marriage", () => {
		const out = card("marriage", "[U:1:12345],[U:1:67890]", {
			accepterName: "Ann",
			proposerName: "Bob",
		});
		expect(out.title).toBe("Ann accepted Bob's marriage proposal");
		expect(card("marriage", "[U:1:12345],[U:1:67890]").title).toBe(
			"Someone accepted someone's marriage proposal"
		);
	});

	test("type 13 mystery_box", () => {
		const out = card("mystery_box", "202", {
			creatorName: "Ann",
			name: "Crate",
			priceCents: 250,
		});
		expect(out.title).toBe("Ann has created a bundle");
		expect(out.subtitle).toBe('"Crate" for $2.5');
		expect(card("mystery_box", "202", { name: "Crate" }).subtitle).toBe(
			'"Crate"'
		);
	});

	test("type 14 plus_donation", () => {
		const out = card("plus_donation", "9.41,3", {}, "Ann");
		expect(out.title).toBe("Ann has donated S$9.41");
		expect(out.subtitle).toBe("for 3 months of Titan+!");
		expect(card("plus_donation", "3.27,1", {}, "Ann").subtitle).toBe(
			"for 1 month of Titan+!"
		);
		const unsaid = card("plus_donation", "", { months: 3 }, "Ann");
		expect(unsaid.title).toBe("Ann is supporting Titan");
		expect(unsaid.subtitle).toBe("with 3 months of Titan+!");
	});

	test("type 15 lottery_contribution", () => {
		const out = card("lottery_contribution", "6,158.94", {}, "Ann");
		expect(out.title).toBe("Ann has contributed 6 items");
		expect(out.subtitle).toBe("worth S$158.94 to this week's lottery.");
		const free = card("lottery_contribution", "1,0", {}, "Ann");
		expect(free.title).toBe("Ann has contributed 1 item");
		expect(free.subtitle).toBe("to this week's lottery.");
	});

	test("types 16 and 17 community challenges", () => {
		const looked = { name: "Kill 500 bosses", points: 500, progress: 120 };
		expect(card("community_challenge_started", "325", looked).subtitle).toBe(
			"Kill 500 bosses (120/500)"
		);
		expect(
			card("community_challenge_completed", "194", { name: "Win" }).subtitle
		).toBe("Win. Everyone who contributed has been rewarded.");
		expect(card("community_challenge_completed", "194").subtitle).toBe(
			"Everyone who contributed has been rewarded."
		);
		// A week that also pays by place when it ends (#1406).
		expect(
			card("community_challenge_completed", "326", {
				byPlace: true,
				name: "Win",
			}).subtitle
		).toBe(
			"Win. Everyone who contributed has been rewarded. Places 1 to 100 get more when the week ends."
		);
		// A week whose goal unlocked a bonus (#335).
		expect(
			card("community_challenge_completed", "327", {
				bonus: "Every server now gets +100% XP for 24 hours.",
				name: "Win",
			}).subtitle
		).toBe(
			"Win. Everyone who contributed has been rewarded. Every server now gets +100% XP for 24 hours."
		);
	});

	test("every kind reads whole with an empty or a zero payload", () => {
		const zeros = [
			"",
			"0",
			"0////0////0",
			"0////0////0////0",
			"0,0",
			"////////",
		];
		for (const kind of SYSTEM_KINDS) {
			for (const message of zeros) {
				const out = card(kind, message);
				expectWhole(out.title);
				expectWhole(out.subtitle);
			}
		}
	});
});
