// `!cards` (titantf/titan#1954): the sets with what is missing, crafting one or
// all full sets exactly once, and what a craft gave.
//
// Run: bun test src/services/game/player-menus/cards.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	BulkJobModel,
	ProfileModel,
	RateLimitModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { runBulkJobs } from "../../bulk-jobs/worker";
import { ensureCardSeries } from "../../inventory/card-series";
import { SERIES_4_CARDS } from "../../inventory/card-series-4";
import { invalidateStoreCatalog } from "../../inventory/catalog-cache";
import { grantItems } from "../../inventory/items";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

/** Series 2: Titan Maps, 8 cards; the first is Orange Plaza. */
const MAPS = [3801, 3802, 3803, 3804, 3805, 3806, 3807, 3808];
const NONCE = "0123456789abcdef";
const NOBODY = "0".repeat(24);

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"BulkJob",
		"BulkJobDrop",
		"IdempotencyRecord",
		"InventoryItem",
		"RateLimit",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await ensureCardSeries();
	// Something for every roll of a supply crate.
	await StoreItemModel.create(
		["Uncommon", "Rare", "Epic", "Legendary"].map((quality) => ({
			name: `${quality} Hat`,
			price: 100,
			quality,
			type: "Miscellaneous",
		}))
	);
	invalidateStoreCatalog();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
});

async function ownerOf(steamId = A) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${steamId}`);
	}
	return { steamId, userId: profile.userId };
}

async function giveCards(legacyIds: readonly number[], quantity = 1) {
	const owner = await ownerOf();
	const cards = await StoreItemModel.find({
		legacyId: { $in: legacyIds },
	}).lean();
	expect(cards).toHaveLength(legacyIds.length);
	for (const { _id } of cards) {
		// biome-ignore lint/performance/noAwaitInLoops: one after the other
		await grantItems(owner, _id, quantity, undefined, {
			cause: { origin: "drop" },
		});
	}
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/cards?page=${encodeURIComponent(page)}`;

async function read(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page, steamId));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const textsOf = ({ rows }: PlayerMenuScreen) => rows.map(({ text }) => text);

const bodyOf = (action: string, steamId = A) => ({
	action,
	key: crypto.randomUUID(),
	menu: "cards",
	page: "s:2",
	steamId,
});

const pick = (action: string, steamId = A) =>
	sim.request("POST", "/player-menu", bodyOf(action, steamId));

async function done(answer: Response) {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

/** The craft rows on the page of Titan Maps. */
const craftsOf = async () =>
	(await read("s:2")).rows.filter(({ kind }) => kind === "act");

async function firstCraft(): Promise<string> {
	const [row] = await craftsOf();
	if (!row) {
		throw new Error("nothing to craft");
	}
	return row.id;
}

const jobs = () => BulkJobModel.countDocuments({ kind: "cards" });

describe("the pages", () => {
	test("no cards: every set, and where cards come from", async () => {
		const screen = await read();
		expect(screen).toMatchObject({
			site: "/inventory/cards",
			title: "Trading Cards",
		});
		expect(screen.text).toContain("You do not have any trading cards.");
		expect(screen.rows[0]).toMatchObject({
			id: "s:2",
			kind: "page",
			text: "0 of 8: Titan Maps",
		});
	});

	test("full sets come first", async () => {
		await giveCards([3821]);
		await giveCards(MAPS, 2);
		const screen = await read();
		expect(textsOf(screen).slice(0, 2)).toEqual([
			"Ready x2: Titan Maps",
			"1 of 7: The Legends",
		]);
		expect(screen.text).not.toContain("You do not have any");
		expect((await read("", B)).text).toContain("You do not have any");
	});

	test("a set that is not full: the missing cards first, no craft", async () => {
		await giveCards(MAPS.slice(0, 7), 3);
		const { rows, text, title } = await read("s:2");
		expect(title).toBe("Trading Cards -> Series 2: Titan Maps");
		expect(text).toContain("You have 7 of 8 cards.");
		expect(text).toContain(
			"A full set gives 10 random rewards: 1 Legendary, 3 Epic, 3 Rare and 3 Uncommon."
		);
		expect(rows).toHaveLength(9);
		expect(rows[0]).toMatchObject({ off: true, text: "Craft one set" });
		expect(rows[1]?.text).toStartWith("Missing: ");
		expect(rows[2]?.text).toBe("3x Legendary Orange Plaza");
	});

	test("a full set: the confirm says what is used up and what comes back", async () => {
		await giveCards(MAPS);
		const [row, more] = await craftsOf();
		expect(more).toBeUndefined();
		expect(row).toMatchObject({
			confirm:
				"Uses up one of each of the 8 cards of Titan Maps, for good. You get a supply crate with 10 random rewards. It costs no credits.",
			off: false,
			yes: "Craft one set",
		});
	});

	test("a bigger set says its bigger crate, also for many sets", async () => {
		const legends = Array.from({ length: 15 }, (_, index) => 3841 + index);
		await giveCards(legends, 12);
		const screen = await read("s:5");
		expect(screen.text).toContain(
			"A full set gives 14 random rewards: 3 Legendary, 5 Epic, 3 Rare and 3 Uncommon."
		);
		const [one, all] = screen.rows.filter(({ kind }) => kind === "act");
		expect(one?.confirm).toContain("a supply crate with 14 random rewards");
		expect(all?.confirm).toContain(
			"You get 12 supply crates each with 14 random rewards"
		);
		// The longest question there is: its end is not cut off.
		expect(all?.confirm).toEndWith(
			"It costs no credits. Only items from the first crate can be sold to the shop."
		);
	});

	test("a set too long for one menu has a second page, each card once (#5932)", async () => {
		await giveCards([3873]);
		const first = await read("s:4");
		const second = await read("s:4:2");
		expect(first.text).toContain("Page 1 of 2.");
		expect(second.text).toContain("Page 2 of 2.");
		expect(first.rows[0]?.text).toBe("Craft one set");
		expect(first.rows.at(-1)).toMatchObject({
			id: "s:4:2",
			kind: "page",
			text: "More",
		});
		const cards = [...first.rows, ...second.rows]
			.map(({ id }) => id)
			.filter((id) => id.startsWith("c:"));
		expect(cards).toHaveLength(SERIES_4_CARDS.length);
		expect(new Set(cards).size).toBe(SERIES_4_CARDS.length);
		// The one card the player owns comes last.
		expect(second.rows.at(-1)?.text).toStartWith("1x ");
		expect(textsOf(second)).not.toContain("Craft one set");
		expect((await getJson(sim, pathOf("s:4:3"))).status).toBe(404);
	});

	test("a page or a craft that does not exist is 404", async () => {
		const { status } = await getJson(sim, pathOf("s:99"));
		expect(status).toBe(404);
		expect((await getJson(sim, pathOf("x"))).status).toBe(404);
		expect((await getJson(sim, pathOf(`j:${NOBODY}`))).status).toBe(404);
	});
});

describe("crafting", () => {
	test("one set: the cards are used and the rewards are listed", async () => {
		await giveCards(MAPS, 2);
		const { message, screen } = await done(await pick(await firstCraft()));
		expect(message).toStartWith("Crafting 1 set of Series 2: Titan Maps.");
		expect(screen.page).toStartWith("j:");
		expect(screen.text).toContain("0 of 1 set done.");
		expect(textsOf(screen)).toEqual(["Look again"]);
		// Nothing else can be crafted until it is done.
		expect(await craftsOf()).toEqual([]);

		await runBulkJobs();
		const after = await read(screen.page);
		expect(after.text).toContain("Crafted 1 set.");
		expect(after.rows[0]?.text).toBe("1x Legendary Legendary Hat");
		expect(after.rows).toHaveLength(4);
		const { text } = await read("s:2");
		expect(text).toContain("Your cards make 1 set.");
		expect(text).toContain("Crafted so far: 1 set.");
		// The next one is said to be a repeat before it is confirmed.
		expect(text).toContain("Items from this crate can't be sold to the shop.");
		expect((await craftsOf())[0]?.confirm).toEndWith(
			"It costs no credits. Items from this crate can't be sold to the shop."
		);
		expect(textsOf(await read())[0]).toBe("Your last craft: 1 set");
	});

	test("all sets at once", async () => {
		await giveCards(MAPS, 3);
		const [, all] = await craftsOf();
		expect(all?.text).toBe("Craft 3 sets");
		expect(all?.confirm).toStartWith("Uses up 3 of each of the 8 cards");
		expect(all?.confirm).toEndWith(
			"Only items from the first crate can be sold to the shop."
		);
		await done(await pick(all?.id ?? ""));
		await runBulkJobs();
		const { text } = await read("s:2");
		expect(text).toContain("You have 0 of 8 cards.");
		expect(text).toContain("Crafted so far: 3 sets.");
	});

	test("the same confirm twice crafts once, also at the same moment", async () => {
		await giveCards(MAPS, 3);
		const action = await firstCraft();
		const answers = await Promise.all([pick(action), pick(action)]);
		const screens = await Promise.all(answers.map(done));
		expect(screens[0]?.screen.page).toBe(screens[1]?.screen.page);
		expect(await jobs()).toBe(1);
		await runBulkJobs();
		const again = await done(await pick(action));
		expect(again.message).toBe(
			"This was crafted already. No other cards were used."
		);
		expect(await jobs()).toBe(1);
		expect((await read("s:2")).text).toContain("Your cards make 2 sets.");
	});

	test("another craft while one runs starts nothing", async () => {
		await giveCards(MAPS, 3);
		const [one, all] = await craftsOf();
		await done(await pick(one?.id ?? ""));
		const { message } = await done(await pick(all?.id ?? ""));
		expect(message).toBe(
			"A craft is running already. No other cards are used."
		);
		expect(await jobs()).toBe(1);
	});

	test("refused: a card is missing, no such set, an action that is not real", async () => {
		await giveCards(MAPS.slice(1));
		expect(await codeOf(await pick(`craft:2:1:${NONCE}`))).toBe(
			"400 INCOMPLETE_SET"
		);
		expect(await codeOf(await pick(`craft:99:1:${NONCE}`))).toBe(
			"404 SERIES_NOT_FOUND"
		);
		expect(await codeOf(await pick("craft:2:1"))).toBe("404 NOT_FOUND");
		expect(await codeOf(await pick(`craft:2:0:${NONCE}`))).toBe(
			"404 NOT_FOUND"
		);
		expect(await jobs()).toBe(0);
	});

	test("crafts on the website count for the same limit", async () => {
		await giveCards(MAPS);
		const action = await firstCraft();
		await RateLimitModel.create({
			count: 20,
			key: `inventory.craft:u:${String((await ownerOf()).userId)}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect((await pick(action)).status).toBe(429);
		expect(await jobs()).toBe(0);
	});

	test("the result of another player is not shown", async () => {
		await giveCards(MAPS);
		const { screen } = await done(await pick(await firstCraft()));
		expect((await getJson(sim, pathOf(screen.page, B))).status).toBe(404);
	});
});

test("not for a player who is elsewhere, or a banned account", async () => {
	await giveCards(MAPS);
	const body = bodyOf(await firstCraft());
	const elsewhere = await createSimServer(app);
	expect((await getJson(elsewhere, pathOf(""))).status).toBe(403);
	await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
	const send = (from: SimServer) => from.request("POST", "/player-menu", body);
	expect(await codeOf(await send(elsewhere))).toBe("403 NOT_PRESENT");
	expect(await codeOf(await send(sim))).toBe("403 FORBIDDEN");
	expect(await jobs()).toBe(0);
});
