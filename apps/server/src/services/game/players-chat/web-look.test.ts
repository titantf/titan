// A website line in game looks like what its sender types in game
// (titantf/titan#1723): their prefix, tags, paint and chat colour.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { byteLength } from "@hype/contracts/name-tags";
import {
	ChatMessageModel,
	GLOBAL_CHAT_CHANNEL,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import type { App } from "../../../app";
import type { PlayerLook } from "../../chat/mention-look";
import { MENTION_PEOPLE_CACHE } from "../../chat/mention-people";
import { discordLine, drawSenderLine } from "../../chat/sender-look";
import { clearCache } from "../../stats/cache";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	addressOf,
	B,
	getJson,
	resetPlayersChat,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	clearCache(MENTION_PEOPLE_CACHE);
});

async function join(sim: SimServer, steamId: string, name: string) {
	sim.connect(steamId, name);
	sim.emit("server.player", null, { action: "join", name, steamId });
	await sim.flush();
	clearCache(MENTION_PEOPLE_CACHE);
}

/** B puts on an item of `type`. */
async function wear(
	sim: SimServer,
	slot: string,
	type: string,
	item: { function: string; name: string }
) {
	const last = await StoreItemModel.countDocuments({});
	const def = await StoreItemModel.create({
		...item,
		legacyId: 7900 + last,
		price: 0,
		quality: "Rare",
		type,
	});
	const profile = await ProfileModel.findOne({ steamId: B }).lean();
	const row = await InventoryItemModel.create({
		itemId: def._id,
		steamId: B,
		userId: profile?.userId,
	});
	sim.emit("items.equip", B, { inventoryId: String(row._id), slot });
	await sim.flush();
}

interface Line {
	mentions: string[];
	message: string;
	name: string;
	serverName: string;
	styled: string;
	web: boolean;
}

/** What B wrote on the website, as `sim` gets it. */
async function fromWeb(
	sim: SimServer,
	message: string,
	extra: Record<string, unknown> = {}
): Promise<Line | undefined> {
	const read = (query = "") =>
		getJson<{ items: Line[]; nextCursor: string }>(
			sim,
			`/chat/messages${query}`
		);
	const start = await read();
	await ChatMessageModel.create({
		channel: await addressOf(sim),
		message,
		steamId: B,
		web: true,
		...extra,
	});
	const page = await read(`?after=${start.body.nextCursor}&wait=5`);
	return page.body.items[0];
}

async function server() {
	const sim = await createSimServer(app, { name: "Titan.TF | One" });
	await join(sim, A, "Alpha");
	await join(sim, B, "Kiwi");
	return sim;
}

/** What somebody wrote in the Discord channel, as `sim` gets it. */
const fromDiscord = (
	sim: SimServer,
	message: string,
	extra: Record<string, unknown>
) =>
	fromWeb(sim, message, {
		channel: GLOBAL_CHAT_CHANNEL,
		discordName: "Kiwi [SG]",
		global: true,
		serverName: "Discord",
		web: false,
		...extra,
	});

/** The default prefix of a new player. */
const LEVEL = "\u0007B0C3D9Lvl 1 \u0007FFFFFF| ";

describe("a website line in game (#1723)", () => {
	test("nothing equipped: the same default look as in game", async () => {
		const sim = await server();
		expect(await fromWeb(sim, "hello {red}there")).toMatchObject({
			message: "hello (red)there",
			styled: `${LEVEL}Kiwi : hello (red)there`,
			web: true,
		});
	});

	test("a line break is a space", async () => {
		const sim = await server();
		expect((await fromWeb(sim, "hello\nworld"))?.styled).toBe(
			`${LEVEL}Kiwi : hello world`
		);
	});

	test("a long text ends in an ellipsis, never in half an emoji", async () => {
		const sim = await server();
		for (const text of [
			`${"x".repeat(254)}😀 end`,
			"😀".repeat(250),
			`x${"😀".repeat(249)}`,
			"я".repeat(500),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one listen call at a time
			const line = await fromWeb(sim, text);
			const message = line?.message ?? "";
			// The game servers' JSON reader refuses half a character.
			expect(decodeURIComponent(encodeURIComponent(message))).toBe(message);
			expect(line?.styled.endsWith(message)).toBe(true);
			expect(byteLength(line?.styled ?? "")).toBeLessThanOrEqual(511);
			if (byteLength(text) > 460) {
				expect(message.endsWith("…")).toBe(true);
				expect(byteLength(message)).toBeGreaterThan(450);
			} else {
				expect(message).toBe(text);
			}
		}
	});

	test("title, name tag, name colour and chat colour of the loadout", async () => {
		const sim = await server();
		await ProfileModel.updateOne(
			{ steamId: B },
			{
				$set: {
					customTitle: "Boss",
					customTitleColor: "ABCDEF",
					"gameSettings.chatPrefix": "-1",
				},
			}
		);
		await wear(sim, "nametag", "Name Tag", {
			function: "e7b53b",
			name: "Name Tag: Sir",
		});
		await wear(sim, "chatdye", "Chat Dye", {
			function: "00FF00",
			name: "Green",
		});
		const line = await fromWeb(sim, "gg");
		expect(line?.styled).toBe(
			"\u0007ABCDEFBoss\u00A0\u0007E7B53BSir\u00A0\u0007FFFFFFKiwi : \u000700FF00gg"
		);
	});

	test("an old title colour without its leading zeros", async () => {
		const sim = await server();
		await ProfileModel.updateOne(
			{ steamId: B },
			{
				$set: {
					customTitle: "Boss",
					customTitleColor: "FF00",
					"gameSettings.chatPrefix": "-1",
				},
			}
		);
		const line = await fromWeb(sim, "gg");
		expect(line?.styled).toBe("\u000700FF00Boss\u00A0\u0007FFFFFFKiwi : gg");
	});

	test("a mention in it still shows the player's name", async () => {
		const sim = await server();
		const line = await fromWeb(sim, "hi @alpha!", {
			mentions: [{ length: 6, notify: true, start: 3, steamId: A }],
		});
		expect(line?.styled).toBe(
			`${LEVEL}Kiwi : hi \u0007FFFFFFAlpha\u0007FFFFFF!`
		);
	});
});

describe("a line from Discord in game (#2003)", () => {
	const STRANGER = "discord:0123456789abcdef";

	test("a player who shows there: the look of a website line", async () => {
		const sim = await server();
		expect(await fromDiscord(sim, "gg", {})).toMatchObject({
			name: "Kiwi",
			serverName: "Discord",
			styled: `${LEVEL}Kiwi : gg`,
		});
	});

	test("anyone else: the Discord name, the username quieter beside it", async () => {
		const sim = await server();
		expect(
			await fromDiscord(sim, "gg", {
				discordUsername: "alpha",
				steamId: STRANGER,
			})
		).toMatchObject({
			// A player of that name is on the server and hears nothing.
			mentions: [],
			name: "Kiwi [SG]",
			styled: "\u0007FFFFFFKiwi [SG] \u00079A9A9A@alpha\u0007FFFFFF : gg",
		});
		expect(
			await fromDiscord(sim, "plain", { steamId: STRANGER })
		).toMatchObject({ name: "Kiwi [SG]", styled: "" });
	});

	test("a message that needs the room keeps all of it", () => {
		const line = { name: "Kiwi", username: "kiwi_tf" };
		expect(discordLine({ ...line, message: "x".repeat(400) })).toContain(
			"@kiwi_tf"
		);
		expect(discordLine({ ...line, message: "x".repeat(500) })).toBe("");
	});
});

describe("drawSenderLine", () => {
	const look = (over: Partial<PlayerLook["look"]> = {}) =>
		({
			look: {
				color: "B8383B",
				icons: [{ color: "EF4293", glyph: "❤" }],
				name: "Kiwi",
				tags: {
					front: {
						color: "ff0000",
						gradient: "sweep 4 FFD700 5EE3F2",
						text: "Gradient",
					},
				},
				title: null,
				...over,
			},
			slots: { chatdye: { function: "00FF00" } },
		}) as unknown as PlayerLook;
	const prefix = [{ color: "#FBECCB", text: "Lvl 12 | " }];

	test("a gradient tag keeps its colours, the prefix the default one", () => {
		const line = drawSenderLine(look(), prefix, { before: 20, message: "gg" });
		expect(line.startsWith("Lvl 12 | \u0007EF4293❤\u00A0\u0007")).toBe(true);
		// Eight letters, eight colours.
		expect(line).toContain("\u0007FFD700G");
		expect(line).toContain("\u00075EE3F2t");
		expect(line.endsWith("Kiwi\u0007FFFFFF : \u000700FF00gg")).toBe(true);
	});

	test("the look gives way before the line is split, never the message", () => {
		const message = "x".repeat(180);
		const line = drawSenderLine(look(), prefix, { before: 20, message });
		expect(20 + byteLength(line)).toBeLessThanOrEqual(252);
		expect(line).not.toContain("\u0007FFD700G");
		expect(line.endsWith(`\u000700FF00${message}`)).toBe(true);
		const long = "y".repeat(400);
		const two = drawSenderLine(look(), prefix, { before: 20, message: long });
		expect(two).toBe(`\u0007B8383BKiwi\u0007FFFFFF : \u000700FF00${long}`);
	});

	test("rainbow tag, name and message (#168), while Titan+ lasts", () => {
		const plain = look({
			icons: [],
			tags: null,
			title: { color: "00FFFF", text: "Me" },
		});
		const rainbow = (saved: object, plusUntil: Date): PlayerLook =>
			({
				...plain,
				card: { plusUntil },
				profile: saved,
			}) as unknown as PlayerLook;
		const later = new Date(Date.now() + 60_000);
		const all = {
			chatRainbowMessage: true,
			chatRainbowName: true,
			chatRainbowTag: true,
		};
		const line = { before: 20, message: "g g" };
		const NAME = "\u0007B8383BKiwi";
		const TAG = "\u000700FFFFMe\u00A0";
		expect(drawSenderLine(rainbow(all, later), [], line)).toBe(
			"\u0007FF6B6BM\u0007C58BFFe\u00A0\u0007FF6B6BK\u0007FFE066i\u00074DD2FFw\u0007C58BFFi\u0007FFFFFF : \u0007FF6B6Bg \u0007C58BFFg"
		);
		expect(
			drawSenderLine(rainbow({ chatRainbowMessage: true }, later), [], line)
		).toBe(`${TAG}${NAME}\u0007FFFFFF : \u0007FF6B6Bg \u0007C58BFFg`);
		expect(drawSenderLine(rainbow(all, new Date(0)), [], line)).toBe(
			`${TAG}${NAME}\u0007FFFFFF : \u000700FF00g g`
		);
	});

	test("the divider they wear stands between name and message", () => {
		const worn = look({ icons: [], tags: null });
		const line = drawSenderLine(
			{
				...worn,
				slots: { prefixdivider: { function: "#FFD700|»" } },
			} as unknown as PlayerLook,
			[],
			{ before: 20, message: "gg" }
		);
		expect(line).toBe("\u0007B8383BKiwi \u0007FFD700»\u0001 \u0007FFFFFFgg");
	});
});
