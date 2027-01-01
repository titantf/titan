// The bot API's world and holdings routes (/api/discord/bot/guild, /item,
// /events, /inventory, /wallet) through the real app and a test database.

import { beforeAll, describe, expect, test } from "bun:test";
import { emblemTileSvg } from "@hype/contracts/guild-emblem-art";
import { GUILD_COLORS, GUILD_EMBLEMS } from "@hype/contracts/guilds-limits";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import {
	type InventoryView,
	inventoryViewSchema,
	type WalletView,
	walletViewSchema,
} from "./holdings-schemas";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";
import {
	type EventsView,
	eventsViewSchema,
	type GuildInviteAnswer,
	type GuildView,
	guildViewSchema,
	type ItemLookup,
	itemLookupSchema,
} from "./world-schemas";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { call, steamIds, userIds } = await bootBotApi();
const {
	BanModel,
	EventModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	InventoryItemModel,
	MarketListingModel,
	ProfileModel,
	StoreItemModel,
} = await import("@hype/db");
const { clearCache } = await import("../stats/cache");

const HOUR = 3_600_000;

async function get<T>(path: string, discordId?: string) {
	const { body, status } = await call(path, { discordId });
	return { body: body as unknown as T, status };
}

let hatId = "";

beforeAll(async () => {
	const [hat, cap] = await StoreItemModel.create([
		{
			description: "A fixture hat",
			image: "images/items/fixture-hat.png",
			name: "Fixture Hat",
			price: 1500,
			quality: "Rare",
			type: "Hat",
		},
		{ name: "Fixture Hat Deluxe", price: 0, quality: "Common", type: "Hat" },
		{
			// A legacy row: escaped and Windows line breaks (#1257).
			description: "Line one\\nLine two\r\nLine three",
			name: "Fixture Scroll",
			price: 100,
			quality: "Common",
			type: "Miscellaneous",
		},
	]);
	hatId = String(hat?._id);
	await InventoryItemModel.create([
		{ itemId: hat?._id, quantity: 1, userId: userIds.Alpha },
		{ itemId: hat?._id, quantity: 1, userId: userIds.Alpha },
		{
			itemId: cap?._id,
			level: 42,
			quantity: 1,
			unusual: 13,
			userId: userIds.Alpha,
		},
	]);
	await ProfileModel.updateOne(
		{ userId: userIds.Alpha },
		{ $set: { credits: 12_345, gems: 7 } }
	);
	const guild = await GuildModel.create({
		color: "#3b82f6",
		description: "Fixture guild",
		emblem: "shield",
		memberCount: 2,
		name: "Fixture Guild",
		nameKey: "fixtureguild",
		ownerId: userIds.Alpha,
		score: 5000,
		tag: "FIX",
	});
	await GuildMemberModel.create([
		{
			guildId: guild._id,
			rank: "owner",
			steamId: steamIds.Alpha,
			userId: userIds.Alpha,
		},
		{ guildId: guild._id, steamId: steamIds.Bravo, userId: userIds.Bravo },
	]);
	const now = Date.now();
	await EventModel.create([
		{
			endAt: new Date(now + HOUR),
			startAt: new Date(now - HOUR),
			title: "Fixture live event",
		},
		{
			endAt: new Date(now + 26 * HOUR),
			startAt: new Date(now + 24 * HOUR),
			title: "Fixture next event",
		},
		{
			pending: true,
			startAt: new Date(now + 2 * HOUR),
			title: "Fixture pending event",
		},
		{
			endAt: new Date(now + 40 * 24 * HOUR),
			startAt: new Date(now + 30 * 24 * HOUR),
			title: "Fixture far event",
		},
	]);
});

describe("GET /guild", () => {
	test("a guild by tag in any case, its owner and top members", async () => {
		const { body, status } = await get<GuildView>("/guild?tag=fix");
		expect(status).toBe(200);
		expect(guildViewSchema.parse(body)).toEqual(body);
		expect(body).toMatchObject({
			guild: {
				emblemSvg: emblemTileSvg("shield", "#3b82f6"),
				memberCount: 2,
				name: "Fixture Guild",
				owner: "Alpha",
				score: 5000,
				tag: "FIX",
			},
			lastWeek: null,
			status: "ok",
		});
		if (body.status === "ok") {
			expect(body.top.map((m) => [m.name, m.rank])).toEqual([
				["Alpha", "owner"],
				["Bravo", "member"],
			]);
		}
	});

	for (const [n, emblem] of GUILD_EMBLEMS.entries()) {
		const color = GUILD_COLORS[n] ?? "#3b82f6";
		test(`the guild's own emblem and colour: ${emblem} on ${color}`, async () => {
			await GuildModel.updateOne({ tag: "FIX" }, { $set: { color, emblem } });
			clearCache();
			const { body } = await get<GuildView>("/guild?tag=fix");
			const svg = body.status === "ok" ? body.guild.emblemSvg : undefined;
			expect(svg).toContain(color);
			expect(svg).toBe(emblemTileSvg(emblem, color));
		});
	}

	test("an unknown or malformed tag", async () => {
		const answers = await Promise.all(
			["NOPE", "a", "!!!!"].map((tag) => get<GuildView>(`/guild?tag=${tag}`))
		);
		for (const { body } of answers) {
			expect(body).toEqual({ status: "not_found" });
		}
	});

	test("needs a tag", async () => {
		expect((await get("/guild")).status).toBe(400);
	});
});

describe("POST /guild/accept", () => {
	const accept = async (tag: string, discordId?: string) => {
		const { body, status } = await call("/guild/accept", {
			body: { tag },
			discordId,
			method: "POST",
		});
		return { body: body as unknown as GuildInviteAnswer, status };
	};
	const guildId = async () =>
		(await GuildModel.findOne({ tag: "FIX" }).lean())?._id;
	const isMember = async () =>
		Boolean(await GuildMemberModel.exists({ userId: userIds.Hidden }));

	test("without an invite, a link or such a guild nothing changes", async () => {
		expect((await accept("FIX", ID.hidden)).body).toEqual({
			status: "no_invite",
		});
		expect((await accept("FIX", ID.nobody)).body).toEqual({
			status: "not_linked",
		});
		expect((await accept("NOPE", ID.hidden)).body).toEqual({
			status: "not_found",
		});
		expect((await accept("FIX")).status).toBe(400);
		expect(await isMember()).toBe(false);
	});

	test("an invite that ran out is not one, and a banned player joins nothing", async () => {
		const invite = {
			byId: userIds.Alpha,
			guildId: await guildId(),
			kind: "invite" as const,
			steamId: steamIds.Hidden,
			userId: userIds.Hidden,
		};
		await GuildPendingModel.create({
			...invite,
			expiresAt: new Date(Date.now() - HOUR),
		});
		expect((await accept("FIX", ID.hidden)).body).toEqual({
			status: "no_invite",
		});
		await GuildPendingModel.deleteMany({ userId: userIds.Hidden });
		await GuildPendingModel.create({
			...invite,
			expiresAt: new Date(Date.now() + HOUR),
		});
		const ban = await BanModel.create({
			permanent: true,
			reason: "Fixture",
			steamId: steamIds.Hidden,
		});
		expect((await accept("FIX", ID.hidden)).body).toEqual({ status: "banned" });
		expect(await isMember()).toBe(false);
		await BanModel.deleteOne({ _id: ban._id });
	});

	test("joins with the open invite, once; a second try says they are in (#2205)", async () => {
		const joined = {
			name: "Fixture Guild",
			status: "joined" as const,
			tag: "FIX",
		};
		expect((await accept("fix", ID.hidden)).body).toEqual(joined);
		expect(await isMember()).toBe(true);
		expect(
			await GuildPendingModel.exists({ userId: userIds.Hidden })
		).toBeNull();
		// The first answer got lost on its way to the bot: they try again.
		expect((await accept("FIX", ID.hidden)).body).toEqual(joined);
		expect(
			await GuildMemberModel.countDocuments({ userId: userIds.Hidden })
		).toBe(1);
	});

	test("in another guild: the website's reason", async () => {
		const other = await GuildModel.create({
			color: "#3b82f6",
			description: "",
			emblem: "shield",
			memberCount: 1,
			name: "Second Guild",
			nameKey: "secondguild",
			ownerId: userIds.Alpha,
			tag: "SEC",
		});
		await GuildPendingModel.create({
			byId: userIds.Alpha,
			expiresAt: new Date(Date.now() + HOUR),
			guildId: other._id,
			kind: "invite",
			steamId: steamIds.Hidden,
			userId: userIds.Hidden,
		});
		expect((await accept("SEC", ID.hidden)).body).toEqual({
			message: "You are already in a guild. Leave it first.",
			status: "refused",
		});
	});
});

describe("GET /item", () => {
	test("an exact name wins, the other matches are listed", async () => {
		const { body } = await get<ItemLookup>("/item?q=fixture%20hat");
		expect(itemLookupSchema.parse(body)).toEqual(body);
		expect(body).toMatchObject({
			also: ["Fixture Hat Deluxe"],
			item: {
				image: "/assets/images/items/fixture-hat.png",
				name: "Fixture Hat",
				quality: "Rare",
				shopPrice: 1500,
			},
			market: { listings: 0, lowestListing: null, volume7d: 0 },
			status: "ok",
		});
	});

	test("by id, and a name nothing matches", async () => {
		const byId = await get<ItemLookup>(`/item?q=${hatId}`);
		expect(byId.body).toMatchObject({
			also: [],
			item: { name: "Fixture Hat" },
		});
		const none = await get<ItemLookup>("/item?q=no%20such%20thing");
		expect(none.body).toEqual({ status: "not_found" });
	});

	test("an exact name wins over any number of others (#3897)", async () => {
		const base = { price: 0, quality: "Common", type: "Hat" };
		await StoreItemModel.create([
			..."ABCDEFGH"
				.split("")
				.map((letter) => ({ ...base, name: `${letter} Zebra Cap` })),
			{ ...base, name: "Zebra" },
		]);
		clearCache();
		const { body } = await get<ItemLookup>("/item?q=zebra");
		expect(body).toMatchObject({
			also: ["A", "B", "C", "D", "E"].map((letter) => `${letter} Zebra Cap`),
			item: { name: "Zebra" },
		});
	});

	test("finds what no trade may ask for, as the catalogue does (#3898)", async () => {
		const base = { price: 0, quality: "Common" };
		await StoreItemModel.create([
			{
				...base,
				function: "Item_EXPPack500",
				name: "Quokka EXP Pack",
				type: "Consumable",
			},
			{
				...base,
				function: "Item_Gift25",
				name: "Quokka Gift Card",
				type: "Consumable",
			},
			{
				...base,
				isTradable: false,
				name: "Quokka Bound Hat",
				type: "Hat",
			},
			{ ...base, name: "Quokka Test", retiredAt: new Date(), type: "Hat" },
		]);
		clearCache();
		const names = ["Quokka EXP Pack", "Quokka Gift Card", "Quokka Bound Hat"];
		const answers = await Promise.all(
			names.map((name) =>
				get<ItemLookup>(`/item?q=${encodeURIComponent(name)}`)
			)
		);
		expect(answers.map((answer) => answer.body)).toMatchObject(
			names.map((name) => ({ item: { name }, status: "ok" }))
		);
		// Withdrawn, and nobody has one: the catalogue hides it too.
		const hidden = await get<ItemLookup>("/item?q=quokka%20test");
		expect(hidden.body).toEqual({ status: "not_found" });
	});

	test("the shop price is what the shop charges now", async () => {
		const base = { price: 1000, quality: "Common", type: "Hat" };
		const items = await StoreItemModel.create([
			{ ...base, name: "Deal Cap", sale: 0.25 },
			{ ...base, name: "Late Cap", saleEndsAt: Date.now() - HOUR },
			{ ...base, name: "Open Cap", saleEndsAt: Date.now() + HOUR },
			{ ...base, name: "Retired Cap", retiredAt: new Date() },
			{ ...base, function: "Item_Gift_1000", name: "Card Cap", sale: 0.25 },
		]);
		const prices = await Promise.all(
			items.map(async (item) => {
				const { body } = await get<ItemLookup>(`/item?q=${item._id}`);
				return body.status === "ok" ? body.item.shopPrice : "not found";
			})
		);
		expect(prices).toEqual([750, null, 1000, null, 1000]);
	});

	test("counts the listings for credits, not those that ask for items", async () => {
		const base = { price: 1000, quality: "Common", type: "Hat" };
		const [mixed, swap] = await StoreItemModel.create([
			{ ...base, name: "Mixed Cap" },
			{ ...base, name: "Swap Cap" },
		]);
		const sellerId = userIds.Alpha;
		await MarketListingModel.create([
			{ itemId: mixed?._id, price: 900, sellerId },
			{ forItems: true, itemId: mixed?._id, price: 0, sellerId },
			{ forItems: true, itemId: swap?._id, price: 50, sellerId },
		]);
		clearCache();
		const answers = await Promise.all(
			[mixed, swap].map((item) => get<ItemLookup>(`/item?q=${item?._id}`))
		);
		expect(answers.map((answer) => answer.body)).toMatchObject([
			{ market: { listings: 1, lowestListing: 900 } },
			{ market: { listings: 0, lowestListing: null } },
		]);
	});

	test("a multi-line description arrives with real line breaks (#1257)", async () => {
		const { body } = await get<ItemLookup>("/item?q=fixture%20scroll");
		expect(body).toMatchObject({
			item: {
				description: "Line one\nLine two\nLine three",
				name: "Fixture Scroll",
			},
			status: "ok",
		});
	});
});

describe("GET /events", () => {
	test("live first, then the next ones; pending and far ones left out", async () => {
		const { body } = await get<EventsView>("/events");
		expect(eventsViewSchema.parse(body)).toEqual(body);
		expect(body.events.map((e) => [e.title, e.live])).toEqual([
			["Fixture live event", true],
			["Fixture next event", false],
		]);
	});
});

describe("GET /inventory and /wallet", () => {
	test("need the asker; not linked says so", async () => {
		expect((await get("/inventory")).status).toBe(400);
		expect((await get("/wallet")).status).toBe(400);
		expect((await get("/inventory", ID.nobody)).body).toEqual({
			status: "not_linked",
		});
		expect((await get("/wallet", ID.nobody)).body).toEqual({
			status: "not_linked",
		});
	});

	test("the asker's items: count, value and the most valuable first", async () => {
		const { body } = await get<InventoryView>("/inventory", ID.alpha);
		expect(inventoryViewSchema.parse(body)).toEqual(body);
		expect(body).toMatchObject({
			held: 0,
			status: "ok",
			steamId: steamIds.Alpha,
			total: 3,
		});
		if (body.status === "ok") {
			expect(body.valueCents).toBeGreaterThanOrEqual(0);
			expect(body.top.map((i) => [i.name, i.count, i.detail])).toEqual([
				["Fixture Hat", 2, null],
				[
					"Unusual Fixture Hat Deluxe",
					1,
					"Level 42 Hat, Unusual Effect: Burning Flames",
				],
			]);
		}
	});

	test("the asker's balances", async () => {
		const { body } = await get<WalletView>("/wallet", ID.alpha);
		expect(walletViewSchema.parse(body)).toEqual(body);
		expect(body).toEqual({
			status: "ok",
			wallets: [
				{ balance: 12_345, change24h: 0, currency: "credits" },
				{ balance: 7, change24h: 0, currency: "gems" },
				{ balance: 0, change24h: 0, currency: "luckycoins" },
				{ balance: 0, change24h: 0, currency: "tickets" },
			],
		});
	});
});
