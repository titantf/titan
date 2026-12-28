// /guild, /item, /market and /events: what each one shows and what it says
// when there is nothing to show. /inventory and /wallet are in holdings.test.ts.
import { describe, expect, test } from "bun:test";

import type { GuildInviteAnswer } from "../src/backend-world";
import { ID } from "./fixtures";
import { bot, SITE } from "./game-bot";
import { EVENT_ID, events, guild, ITEM_ID, item } from "./world-fixtures";

const STRING = 3;
const opt = (name: string, value: string) => [{ name, type: STRING, value }];
const links = (buttons: { label: string; url: string }[]) =>
	buttons.map(({ label, url }) => ({ label, url }));

describe("/guild", () => {
	test("a guild by tag: summary, last week and the top members", async () => {
		const { calls, run } = bot();
		const res = await run("guild", undefined, opt("tag", " fix "));
		expect(calls).toEqual(["guild:fix"]);
		expect(res.private).toBe(false);
		expect(links(res.buttons)).toEqual([
			{ label: "Guild page", url: `${SITE}/guilds/FIX` },
		]);
		expect(res.card?.right).toBe("[FIX]");
		const [hero, tiles, members] = res.card?.blocks ?? [];
		expect(hero).toMatchObject({
			figure: { label: "Season place", value: "#3" },
			lines: [
				"[FIX] · Guildmaster Fixture Alpha",
				"Payload every night. Friendly, loud, and [x](https://e.x).",
			],
			name: "Fixture Guild",
		});
		expect(tiles).toEqual({
			items: [
				{ label: "Members", value: "14 / 20" },
				{ currency: "xp", label: "XP", value: "1,204,500" },
				{ label: "Playtime", value: "1,834 h" },
				{ label: "Last week", value: "#5 of 42" },
			],
			type: "tiles",
		});
		if (members?.type !== "rows") {
			throw new Error("no member rows");
		}
		expect(members.rows[0]).toEqual({
			currency: "xp",
			note: "Guildmaster · Level 50",
			rank: 1,
			text: "Fixture Alpha",
			values: ["354,840"],
		});
		expect(res.embed?.description).toContain("354,840 XP");
		expect(res.embed?.description).toContain("\\@every");
		expect(res.embed?.description).not.toContain("](https://e.x)");
	});

	test("unknown tag and no tag at all", async () => {
		const none = bot({
			guild: () => Promise.resolve({ status: "not_found" }),
		});
		const missing = await none.run("guild", undefined, opt("tag", "N*PE"));
		expect(missing.private).toBe(true);
		expect(missing.content).toContain('"N\\*PE"');
		const { calls, run } = bot();
		expect((await run("guild", undefined, opt("tag", "  "))).private).toBe(
			true
		);
		expect(calls).toEqual([]);
	});

	test("a guild that took no part last week and has no place", async () => {
		const base = guild();
		if (base.status !== "ok") {
			throw new Error("fixture");
		}
		const { run } = bot({
			guild: () =>
				Promise.resolve({
					...base,
					guild: { ...base.guild, position: null },
					lastWeek: null,
					top: [],
				}),
		});
		const res = await run("guild", undefined, opt("tag", "FIX"));
		const [hero, tiles, rest] = res.card?.blocks ?? [];
		expect(hero).toMatchObject({ figure: { value: "None" } });
		expect(tiles).toMatchObject({
			items: [{}, {}, {}, { label: "Last week", value: "No score" }],
		});
		expect(rest).toBeUndefined();
	});
});

describe("/guild accept", () => {
	const accept = [
		...opt("tag", " fix "),
		{ name: "accept", type: 5, value: true },
	];

	test("takes the invite for the caller and answers in private", async () => {
		const { calls, run } = bot();
		const res = await run("guild", undefined, accept);
		expect(calls).toEqual([`accept:${ID.alpha}:fix`]);
		expect(res.private).toBe(true);
		expect(res.card).toBeUndefined();
		expect(res.content).toBe(
			"You are now a member of **Fixture Guild** (FIX)."
		);
		expect(links(res.buttons)).toEqual([
			{ label: "Guild page", url: `${SITE}/guilds/FIX` },
		]);
	});

	test("accept:False shows the guild", async () => {
		const { calls, run } = bot();
		await run("guild", undefined, [
			...opt("tag", "FIX"),
			{ name: "accept", type: 5, value: false },
		]);
		expect(calls).toEqual(["guild:FIX"]);
	});

	test.each<[GuildInviteAnswer, string]>([
		[{ status: "no_invite" }, "no open invite for you"],
		[{ status: "not_linked" }, "not linked"],
		[{ status: "not_found" }, 'No guild has the tag "fix"'],
		[{ status: "banned" }, `appeal it at ${SITE}/banned`],
		[
			{ message: "This guild already has 20 members.", status: "refused" },
			"already has 20 members",
		],
	])("%o is said in private", async (answer, text) => {
		const { run } = bot({ acceptGuildInvite: () => Promise.resolve(answer) });
		const res = await run("guild", undefined, accept);
		expect(res.private).toBe(true);
		expect(res.content).toContain(text);
	});
});

describe("/item and /market", () => {
	test("/item: the shop price, the cheapest listing and other matches", async () => {
		const { calls, run } = bot();
		const res = await run("item", undefined, opt("name", "fixture hat"));
		expect(calls).toEqual(["item:fixture hat"]);
		expect(res.private).toBe(false);
		expect(res.card?.title).toBe("Item");
		expect(res.card?.right).toBe("Rare");
		expect(links(res.buttons)).toEqual([
			{ label: "Market", url: `${SITE}/market/${ITEM_ID}` },
			{ label: "Shop", url: `${SITE}/shop` },
		]);
		const [hero, tiles, more] = res.card?.blocks ?? [];
		expect(hero).toMatchObject({
			figure: { currency: "credits", label: "Shop", value: "$15.00" },
			lines: ["Rare Hat", "A hat for fixtures."],
			name: "Fixture Hat",
			picture: null,
		});
		expect(tiles).toEqual({
			items: [
				{ currency: "credits", label: "Lowest listing", value: "$13.25" },
				{ label: "Listings", value: "12" },
				{ label: "Sold in 7 days", value: "48" },
			],
			type: "tiles",
		});
		expect(more).toBeUndefined();
		// Text of the message: a card cuts a long line of names off.
		expect(res.content).toBe(
			"Also found: Fixture Hat Deluxe, Fixture Hat Mini. Type the full name to pick one."
		);
	});

	test("/market: listings, buy orders and sales", async () => {
		const { run } = bot();
		const res = await run("market", undefined, opt("name", "Fixture Hat"));
		expect(res.card?.title).toBe("Market");
		const [hero, orders, sales] = res.card?.blocks ?? [];
		expect(hero).toMatchObject({
			figure: { currency: "credits", label: "Lowest", value: "$13.25" },
		});
		expect(orders).toEqual({
			items: [
				{ label: "Listings", value: "12" },
				{ currency: "credits", label: "Top buy order", value: "$12.00" },
				{ label: "Buy orders", value: "3 for 7" },
			],
			type: "tiles",
		});
		expect(sales).toEqual({
			items: [
				{ currency: "credits", label: "Median 24 hours", value: "$13.50" },
				{ currency: "credits", label: "Median 7 days", value: "$13.90" },
				{ label: "Sold 24 h / 7 d", value: "6 / 48" },
				{ label: "7 day change", value: "-4.2%" },
			],
			type: "tiles",
		});
	});

	test("not in the shop, never sold, and nothing found", async () => {
		const quiet = item();
		if (quiet.status !== "ok") {
			throw new Error("fixture");
		}
		const { run } = bot({
			item: () =>
				Promise.resolve({
					...quiet,
					also: [],
					item: { ...quiet.item, shopPrice: null },
					market: {
						...quiet.market,
						change7dPct: null,
						lowestListing: null,
						median7d: null,
						median24h: null,
						topOrder: null,
						volume7d: 0,
						volume24h: 0,
					},
				}),
		});
		const res = await run("market", undefined, opt("name", "x"));
		expect(res.card?.blocks).toHaveLength(3);
		expect(JSON.stringify(res.card?.blocks)).toContain('"No sales"');
		const shopless = await run("item", undefined, opt("name", "x"));
		expect(links(shopless.buttons).map((b) => b.label)).toEqual(["Market"]);
		const none = bot({ item: () => Promise.resolve({ status: "not_found" }) });
		const missing = await none.run("item", undefined, opt("name", "[zz]"));
		expect(missing.private).toBe(true);
		expect(missing.content).toContain('"\\[zz\\]"');
	});

	test("sold this week but not the week before: the change is New", async () => {
		const found = item();
		if (found.status !== "ok") {
			throw new Error("fixture");
		}
		const { run } = bot({
			item: () =>
				Promise.resolve({
					...found,
					market: { ...found.market, change7dPct: null },
				}),
		});
		const res = await run("market", undefined, opt("name", "x"));
		expect(res.card?.blocks[2]).toMatchObject({
			items: [{}, {}, {}, { label: "7 day change", value: "New" }],
		});
	});

	test("a three-line description keeps its lines apart (#1257)", async () => {
		const base = item();
		if (base.status !== "ok") {
			throw new Error("fixture");
		}
		const description = "Line one\nLine two\r\n\r\nLine three\n";
		const { run } = bot({
			item: () =>
				Promise.resolve({ ...base, item: { ...base.item, description } }),
		});
		const res = await run("item", undefined, opt("name", "fixture hat"));
		const about = "Line one · Line two · Line three";
		expect(res.card?.blocks[0]).toMatchObject({ lines: ["Rare Hat", about] });
		expect(res.embed?.description).toContain(about);
		expect(res.embed?.description).not.toContain("\\n");
	});
});

describe("/events", () => {
	test("live first with its end, then the next ones with the going count", async () => {
		const { calls, run } = bot();
		const res = await run("events");
		expect(calls).toEqual(["events"]);
		expect(res.card?.right).toBe("1 live");
		const [list] = res.card?.blocks ?? [];
		if (list?.type !== "rows") {
			throw new Error("no event rows");
		}
		expect(list.rows.map((r) => [r.text, r.note, r.values])).toEqual([
			[
				"Fixture Payload Night",
				"Live until Tue 15 Dec, 14:00 UTC",
				["18 going"],
			],
			["Fixture [x](https://e.x) @everyone", "Starts Sun 20 Dec", ["4 going"]],
			["Fixture MvM", "Starts Mon 21 Dec, 18:00 UTC", ["0 going"]],
		]);
		expect(links(res.buttons)).toEqual([
			{ label: "Events", url: `${SITE}/events` },
			{ label: "Fixture Payload Night", url: `${SITE}/events/${EVENT_ID}` },
			{
				label: "Fixture [x](https://e.x) @everyone",
				url: `${SITE}/events/65f0000000000000000000e2`,
			},
		]);
		expect(res.embed?.description).toContain("\\@every");
	});

	test("a whole day keeps its date, wherever its maker lives", async () => {
		const [first] = events().events;
		if (!first) {
			throw new Error("no fixture event");
		}
		const day = { ...first, allDay: true, endAt: null, live: false };
		const { run } = bot({
			events: () =>
				Promise.resolve(
					events({
						events: [
							// Midnight of 20 December in Singapore and in New York.
							{ ...day, startAt: "2026-12-19T16:00:00.000Z" },
							{ ...day, startAt: "2026-12-20T05:00:00.000Z" },
							{ ...day, endAt: "2026-12-16T05:00:00.000Z", live: true },
						],
					})
				),
		});
		const res = await run("events");
		const [list] = res.card?.blocks ?? [];
		if (list?.type !== "rows") {
			throw new Error("no event rows");
		}
		expect(list.rows.map((r) => r.note)).toEqual([
			"Starts Sun 20 Dec",
			"Starts Sun 20 Dec",
			"Live all day",
		]);
		expect(res.content).toContain("live all day");
	});

	test("a long title is a sentence, not a name: whole, colour code and all", async () => {
		const title = "Winter payload marathon with the #ef8141 team";
		const [first] = events().events;
		if (!first) {
			throw new Error("no fixture event");
		}
		const { run } = bot({
			events: () => Promise.resolve(events({ events: [{ ...first, title }] })),
		});
		const res = await run("events");
		const whole = "Winter payload marathon with the \\#ef8141 team";
		expect(res.content).toContain(`**${whole}**`);
		// The embed stands in for a card that cannot be drawn.
		expect(res.embed?.description).toContain(whole);
	});

	test("nothing planned", async () => {
		const { run } = bot({
			events: () => Promise.resolve(events({ events: [] })),
		});
		const res = await run("events");
		expect(res.card?.right).toBeNull();
		expect(res.card?.blocks).toEqual([
			{
				text: "No events in the next two weeks. Plan one on the website.",
				type: "text",
			},
		]);
		expect(links(res.buttons)).toEqual([
			{ label: "Events", url: `${SITE}/events` },
		]);
	});
});
