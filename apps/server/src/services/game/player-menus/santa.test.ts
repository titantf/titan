// The `!santa` menu (titantf/titan#1954): each stage says what the player may
// know and nothing more, a gift is opened once and taken back once.
//
// Run: bun test src/services/game/player-menus/santa.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { ITEM_HOLD_MS } from "@hype/contracts/item-hold";
import {
	InventoryItemModel,
	NotificationModel,
	ProfileModel,
	RateLimitModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import type { EventDoc, SantaActor } from "../../secret-santa/common";
import { autoDeliver } from "../../secret-santa/delivery";
import { finalMatch, matchWaiting } from "../../secret-santa/matching";
import { wrapGift } from "../../secret-santa/parcels";
import { createEvent } from "../../secret-santa/schedule";
import {
	type FixtureStage,
	scheduleForStage,
} from "../../secret-santa/stage-fixture";
import {
	entryOf,
	give,
	inOrder,
	inventoryOf,
	makeItem,
} from "../../secret-santa/test-helpers";
import {
	A,
	B,
	C,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const PLAYERS = [A, B, C];
const NAMES: Record<string, string> = {
	[A]: "Robin Red",
	[B]: "Blue Bell",
	[C]: "Conny Cart",
};
/** Longer than one menu page. */
const LONG_CARD = `Dear friend, ${"merry christmas ".repeat(29)}bye`;
const PAGES = ["", "gift", "got", "card", "how"];

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"SecretSantaEntry",
		"SecretSantaEvent",
		"SecretSantaParcel",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	for (const steamId of PLAYERS) {
		sim.connect(steamId);
	}
	// The server takes at most two more joins than the player count it was told.
	await sim.heartbeat();
	// Joins at the same moment can be in each other's way: the server then asks
	// for one of them again.
	await sim.drain();
	expect(sim.state.outbox).toHaveLength(0);
	await Promise.all(
		PLAYERS.map((steamId) =>
			ProfileModel.updateOne({ steamId }, { $set: { name: NAMES[steamId] } })
		)
	);
	// Items of a new account are on hold for 3 days and cannot be a gift.
	await UserModel.collection.updateMany(
		{},
		{ $set: { createdAt: new Date(Date.now() - 2 * ITEM_HOLD_MS) } }
	);
});

const read = (page = "", steamId = A, from = sim) =>
	getJson(
		from,
		`/players/${steamId}/menus/santa?page=${encodeURIComponent(page)}`
	);

const statusOf = async (page: string) => (await read(page)).status;

async function screenOf(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await read(page, steamId);
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const idsOf = (screen: PlayerMenuScreen) => screen.rows.map(({ id }) => id);

const pick = (
	action: string,
	{
		from = sim,
		key = crypto.randomUUID(),
		steamId = A,
	}: { from?: SimServer; key?: string; steamId?: string } = {}
) =>
	from.request("POST", "/player-menu", {
		action,
		key,
		menu: "santa",
		page: "",
		steamId,
	});

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

async function done(answer: Response): Promise<PlayerMenuActResponse> {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

/** The player as the Secret Santa services take them. */
async function santa(steamId: string): Promise<SantaActor> {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	return {
		name: NAMES[steamId] ?? "",
		role: "user",
		steamId,
		userId: String(profile?.userId),
	};
}

async function eventIn(stage: FixtureStage): Promise<EventDoc> {
	const event = await createEvent(2026, {
		minItemValueCents: 500,
		schedule: scheduleForStage(stage, new Date()),
	});
	if (!event) {
		throw new Error("The event is there already.");
	}
	return event;
}

const moveTo = (stage: FixtureStage) =>
	SecretSantaEventModel.updateOne(
		{ year: 2026 },
		{ $set: scheduleForStage(stage, new Date()) }
	);

/** The player puts in one item, named after them ("Hat 101"). */
async function putIn(steamId: string, card = "") {
	const player = await santa(steamId);
	const itemId = await makeItem({ name: `Hat ${steamId.slice(-3)}` });
	const items = await give(player, itemId);
	await wrapGift(player, { card, items, paper: "pine" }, new Date());
}

/** All three put a gift in and are matched. */
async function matched(card = ""): Promise<EventDoc> {
	const event = await eventIn("join");
	await inOrder(PLAYERS, (steamId) => putIn(steamId, card));
	expect(await matchWaiting(event._id, new Date())).toBe(3);
	return event;
}

/** The same, on opening day. */
async function opening(card = ""): Promise<EventDoc> {
	const event = await matched(card);
	await moveTo("open");
	await finalMatch(event._id, new Date());
	return event;
}

/** The player who gives to A. */
async function santaOfA(): Promise<string> {
	const entry = await entryOf(await santa(A));
	const giver = await ProfileModel.findOne({ userId: entry?.santaId }).lean();
	return giver?.steamId ?? "";
}

/** Everything A can read on any page, as one text. */
async function allPages(): Promise<string> {
	const answers = await Promise.all(PAGES.map((page) => read(page)));
	return JSON.stringify(answers.map(({ body }) => body));
}

function expectNoSecrets(text: string) {
	for (const steamId of [B, C]) {
		expect(text).not.toContain(NAMES[steamId]);
		expect(text).not.toContain(`Hat ${steamId.slice(-3)}`);
		expect(text).not.toContain(steamId);
	}
}

describe("before gifts open", () => {
	test("no event, and one that has not opened yet", async () => {
		const none = await screenOf();
		expect(none).toMatchObject({
			site: "/secret-santa",
			title: "Secret Santa",
		});
		expect(none.text).toStartWith("There is no Secret Santa right now.");
		expect(none.text).toContain("Joining opens in ");
		expect(idsOf(none)).toEqual(["how"]);

		await eventIn("upcoming");
		expect((await screenOf()).text).toContain("Joining has not opened yet.");
		expect(await codeOf(await pick("open"))).toBe("409 NOT_OPEN_YET");
	});

	test("how to join, and the time left", async () => {
		await eventIn("join");
		await putIn(B);
		const { rows, text } = await screenOf();
		expect(text).toContain("You have not joined yet. 1 player joined so far.");
		expect(text).toContain("on the website");
		expect(text).toContain("worth more than $5.00.");
		expect(text).toContain("Joining closes in ");
		expect(rows.map(({ id }) => id)).toEqual(["how"]);
		expect((await screenOf("how")).text).toContain("done on the website.");
		expect(await statusOf("gift")).toBe(404);
		expectNoSecrets(await allPages());
	});

	test("a gift without a match is taken back once", async () => {
		await eventIn("join");
		await putIn(A);
		const player = await santa(A);
		expect(await inventoryOf(player)).toHaveLength(0);
		expect((await screenOf()).text).toContain("Your gift is in.");
		const gift = await screenOf("gift");
		expect(gift.text).toContain("- Hat 101");
		expect(gift.rows).toMatchObject([
			{ id: "take", kind: "act", yes: "Take it back" },
		]);

		const key = crypto.randomUUID();
		const { message, screen } = await done(await pick("take", { key }));
		expect(message).toBe("Taken back. The items are in your inventory.");
		expect(screen.page).toBe("");
		expect(screen.text).toContain("You have not joined yet.");
		// The same confirm sent again, then a new one.
		await done(await pick("take", { key }));
		expect(await codeOf(await pick("take"))).toBe("404 NO_GIFT");
		expect(await inventoryOf(player)).toHaveLength(1);
	});

	test("a matched gift stays, and nobody is named", async () => {
		await matched();
		const home = await screenOf();
		expect(home.text).toContain("stays a secret until gifts open.");
		expect(idsOf(home)).toEqual(["gift", "how"]);
		expect((await screenOf("gift")).rows).toEqual([]);
		expect(await codeOf(await pick("take"))).toBe("409 GIFT_MATCHED");
		expect(await codeOf(await pick("open"))).toBe("409 NOT_OPEN_YET");
		expectNoSecrets(await allPages());
	});

	test("the last match is over, but gifts are not open yet", async () => {
		const event = await matched();
		await moveTo("waiting");
		await finalMatch(event._id, new Date());
		expect((await screenOf()).text).toContain("Gifts open in ");
		expect(await codeOf(await pick("take"))).toBe("409 GIFT_CLOSED");
		expect(await codeOf(await pick("open"))).toBe("409 NOT_OPEN_YET");
		expectNoSecrets(await allPages());
	});

	test("opening day, but the last match has not run", async () => {
		await matched();
		await moveTo("open");
		const home = await screenOf();
		expect(home.text).toStartWith("The last match is still running.");
		expect(idsOf(home)).not.toContain("open");
		expect(await codeOf(await pick("open"))).toBe("409 NOT_OPEN_YET");
		expectNoSecrets(await allPages());
	});

	test("a gift with nobody to go to came back", async () => {
		const event = await eventIn("join");
		await putIn(A);
		await moveTo("waiting");
		await finalMatch(event._id, new Date());
		const home = await screenOf();
		expect(home.text).toContain("your gift is back in your inventory.");
		expect(idsOf(home)).toEqual(["how"]);
		expect(await inventoryOf(await santa(A))).toHaveLength(1);
	});
});

describe("opening a gift", () => {
	test("names the Santa after it is opened, and pays once", async () => {
		await opening();
		const giver = await santaOfA();
		const name = NAMES[giver] ?? "";
		const hat = `Hat ${giver.slice(-3)}`;
		const player = await santa(A);

		// Of three players, the one A gives to is never the one who gives to A.
		const sealed = await screenOf();
		expect(sealed.text).toContain("A gift is here for you.");
		expect(sealed.text).toContain("Your gift goes to ");
		expect(sealed.rows[0]).toMatchObject({
			id: "open",
			kind: "act",
			yes: "Open it",
		});
		const before = await allPages();
		expect(before).not.toContain(name);
		expect(before).not.toContain(hat);

		const key = crypto.randomUUID();
		const { message, screen } = await done(await pick("open", { key }));
		expect(message).toBe(`Your gift from ${name} is in your inventory: ${hat}`);
		expect(screen.text).toContain(`You opened your gift from ${name}.`);
		expect(idsOf(screen)).toEqual(["got", "inv", "gift", "how"]);
		const got = await screenOf("got");
		expect(got.text).toContain(`- ${hat}`);
		expect(got.rows).toEqual([]);

		// The same confirm sent again, then a new one: nothing moves.
		await done(await pick("open", { key }));
		await done(await pick("open"));
		expect(await inventoryOf(player)).toHaveLength(1);
		const opened = { recipientId: player.userId, state: "opened" } as const;
		expect(await SecretSantaParcelModel.countDocuments(opened)).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.userId,
				type: "santa.opened",
			})
		).toBe(1);
	});

	test("many at the same time pay once", async () => {
		await opening();
		await Promise.all(Array.from({ length: 5 }, () => pick("open")));
		expect(await inventoryOf(await santa(A))).toHaveLength(1);
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("a long card goes over several pages", async () => {
		await opening(LONG_CARD);
		expect(await statusOf("card")).toBe(404);
		await done(await pick("open"));
		expect(idsOf(await screenOf("got"))).toEqual(["card"]);
		const first = await screenOf("card");
		expect(first.text).toStartWith("Dear friend, merry");
		expect(first.text).not.toEndWith("..");
		expect(idsOf(first)).toEqual(["card:2"]);
		const second = await screenOf("card:2");
		expect(second.rows).toEqual([]);
		expect(`${first.text} ${second.text}`).toBe(LONG_CARD);
		expect(await statusOf("card:3")).toBe(404);
	});

	test("the giver reads that their gift could not be delivered", async () => {
		const event = await opening();
		const player = await santa(A);
		const entry = await entryOf(player);
		// The one A gives to deletes their account before the delivery.
		await ProfileModel.deleteOne({ userId: entry?.recipientId });
		await moveTo("done");
		expect(await autoDeliver(event._id, new Date())).toEqual({
			delivered: 2,
			failed: 0,
		});
		const home = await screenOf();
		expect(home.text).toContain("The gift you put in could not be delivered");
		expect(home.text).toContain("went to your inventory by itself.");
		expect(idsOf(home)).toEqual(["got", "inv", "how"]);
		expect(await inventoryOf(player)).toHaveLength(2);
	});

	test("a gift nobody opened was delivered, not opened", async () => {
		const event = await opening();
		await moveTo("done");
		expect(await autoDeliver(event._id, new Date())).toEqual({
			delivered: 3,
			failed: 0,
		});
		const { text } = await screenOf();
		expect(text).toContain("went to your inventory by itself.");
		expect(text).toContain("The gift you put in was delivered to ");
		expect(text).not.toContain("opened the gift you put in");
	});

	test("nothing for a player who did not join", async () => {
		const event = await eventIn("join");
		await inOrder([B, C], (steamId) => putIn(steamId));
		await matchWaiting(event._id, new Date());
		await moveTo("open");
		await finalMatch(event._id, new Date());
		const home = await screenOf();
		expect(home.text).toStartWith(
			"Joining is closed. 2 players joined in 2026."
		);
		expect(idsOf(home)).toEqual(["how"]);
		expect(await codeOf(await pick("open"))).toBe("404 NO_PARCEL");
		expectNoSecrets(await allPages());
	});
});

describe("refused", () => {
	test("an unknown page or action is not there", async () => {
		await eventIn("join");
		const pages = await Promise.all(["x", "card:1", "card:99"].map(statusOf));
		expect(pages).toEqual([404, 404, 404]);
		expect((await pick("wrap")).status).toBe(404);
		expect((await pick("toString")).status).toBe(404);
	});

	test("not for a player who is elsewhere, or a banned account", async () => {
		await opening();
		const other = await createSimServer(app);
		expect((await read("", A, other)).status).toBe(403);
		expect((await pick("open", { from: other })).status).toBe(403);
		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		expect(await codeOf(await pick("open"))).toBe("403 FORBIDDEN");
		expect(await InventoryItemModel.countDocuments()).toBe(0);
	});

	test("the website's limit counts here too", async () => {
		await opening();
		await RateLimitModel.create({
			count: 30,
			key: `santa.mutate:u:${(await santa(A)).userId}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await codeOf(await pick("open"))).toBe("429 RATE_LIMITED");
		expect(await InventoryItemModel.countDocuments()).toBe(0);
	});
});
