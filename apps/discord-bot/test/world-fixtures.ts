// What the backend answers /guild, /item, /market, /events, /inventory and
// /wallet with, for tests and sample cards.
import { emblemTileSvg } from "../../../packages/contracts/src/guild-emblem-art";
import type {
	EventsView,
	GuildView,
	InventoryView,
	ItemLookup,
	WalletView,
	WorldBackend,
} from "../src/backend-world";

type Guild = Extract<GuildView, { status: "ok" }>;
type Item = Extract<ItemLookup, { status: "ok" }>;
type Items = Extract<InventoryView, { status: "ok" }>;

export const ITEM_ID = "65f0000000000000000000a1";
export const EVENT_ID = "65f0000000000000000000e1";
export const STEAM_ID = "76561198300000001";

export const guild = (over: Partial<Guild> = {}): GuildView => ({
	guild: {
		createdAt: "2026-10-01T00:00:00.000Z",
		description: "Payload every night. Friendly, loud, and [x](https://e.x).",
		emblemSvg: emblemTileSvg("flame", "#ef4444"),
		joinMode: "request",
		memberCap: 20,
		memberCount: 14,
		name: "Fixture Guild",
		owner: "Fixture Alpha",
		playtimeHours: 1834.4,
		position: 3,
		score: 1_204_500,
		tag: "FIX",
	},
	lastWeek: { of: 42, place: 5, score: 18_250 },
	rankLabels: { member: "Member", officer: "Officer", owner: "Guildmaster" },
	status: "ok",
	top: [
		["Fixture Alpha", "owner", 50, 354_840],
		["<#ef8141>Фикстура Браво", "officer", 49, 331_002, 2],
		["Fixture [x](https://e.x) @everyone", "member", 38, 201_777],
	].map(([name, rank, level, xp, rebirths]) => ({
		level: level as number,
		name: name as string,
		rank: rank as string,
		rebirths: rebirths as number | undefined,
		xp: xp as number,
	})),
	...over,
});

export const item = (over: Partial<Item> = {}): ItemLookup => ({
	also: ["Fixture Hat Deluxe", "Fixture Hat Mini"],
	item: {
		description: "A hat for fixtures.",
		id: ITEM_ID,
		image: null,
		name: "Fixture Hat",
		quality: "Rare",
		shopPrice: 1500,
		type: "Hat",
	},
	market: {
		change7dPct: -4.2,
		listings: 12,
		lowestListing: 1325,
		median7d: 1390,
		median24h: 1350,
		orderCount: 3,
		ordersWanted: 7,
		topOrder: 1200,
		volume7d: 48,
		volume24h: 6,
	},
	status: "ok",
	...over,
});

export const events = (over: Partial<EventsView> = {}): EventsView => ({
	events: [
		{
			allDay: false,
			endAt: "2026-12-15T14:00:00.000Z",
			going: 18,
			id: EVENT_ID,
			live: true,
			startAt: "2026-12-15T11:00:00.000Z",
			title: "Fixture Payload Night",
		},
		{
			allDay: true,
			endAt: null,
			going: 4,
			id: "65f0000000000000000000e2",
			live: false,
			startAt: "2026-12-20T00:00:00.000Z",
			title: "Fixture [x](https://e.x) @everyone",
		},
		{
			allDay: false,
			endAt: "2026-12-21T20:00:00.000Z",
			going: 0,
			id: "65f0000000000000000000e3",
			live: false,
			startAt: "2026-12-21T18:00:00.000Z",
			title: "Fixture MvM",
		},
	],
	...over,
});

export const inventory = (over: Partial<Items> = {}): InventoryView => ({
	held: 1,
	status: "ok",
	steamId: STEAM_ID,
	top: [
		["Fixture Golden Pan", "Legendary", 1, 250_000, "Level 42 Hat"],
		["Fixture Hat", "Rare", 3, 1500],
		["Фикстура pack", "Common", 1, 50],
	].map(([name, quality, count, price, detail]) => ({
		count: count as number,
		detail: (detail as string | undefined) ?? null,
		image: null,
		name: name as string,
		price: price as number,
		quality: quality as string,
	})),
	total: 57,
	valueCents: 263_420,
	...over,
});

export const wallet = (): WalletView => ({
	status: "ok",
	wallets: [
		{ balance: 123_450, change24h: -2500, currency: "credits" },
		{ balance: 340, change24h: 40, currency: "gems" },
		{ balance: 12, change24h: 0, currency: "luckycoins" },
		{ balance: 28, change24h: 3, currency: "tickets" },
	],
});

export const fakeWorldBackend = (calls: string[]): WorldBackend => ({
	acceptGuildInvite(discordId, tag) {
		calls.push(`accept:${discordId}:${tag}`);
		return Promise.resolve({
			name: "Fixture Guild",
			status: "joined",
			tag: "FIX",
		});
	},
	answerGuildInvite(discordId, inviteId, accept) {
		calls.push(`answer:${discordId}:${inviteId}:${accept}`);
		return Promise.resolve(
			accept
				? { message: "You joined [FIX] Fixture Guild.", status: "joined" }
				: {
						message: "You declined the invite from [FIX] Fixture Guild.",
						status: "declined",
					}
		);
	},
	events() {
		calls.push("events");
		return Promise.resolve(events());
	},
	guild(tag) {
		calls.push(`guild:${tag}`);
		return Promise.resolve(guild());
	},
	inventory(discordId) {
		calls.push(`inventory:${discordId}`);
		return Promise.resolve(inventory());
	},
	item(query) {
		calls.push(`item:${query}`);
		return Promise.resolve(item());
	},
	wallet(discordId) {
		calls.push(`wallet:${discordId}`);
		return Promise.resolve(wallet());
	},
});
