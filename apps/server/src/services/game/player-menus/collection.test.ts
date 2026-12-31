// `!collection` (titantf/titan#1954): the book as a menu, a copy slotted and
// taken out once with its XP paid once, and an Auto slot of the copies shown.
//
// Run: bun test src/services/game/player-menus/collection.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	BulkJobModel,
	CollectionSlotModel,
	InventoryItemModel,
	ProfileModel,
	RateLimitModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { invalidateStoreCatalog } from "../../inventory/catalog-cache";
import { grantItems } from "../../inventory/testing";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const NOBODY = "0".repeat(24);
/** What a Rare item pays without a rebirth. */
const RARE_XP = 100;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"BulkJob",
		"CollectionSlot",
		"IdempotencyRecord",
		"InventoryItem",
		"ItemHistory",
		"RateLimit",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
	// The book of these tests holds only what they make.
	await StoreItemModel.deleteMany({});
	invalidateStoreCatalog();
});

async function ownerOf(steamId = A) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${steamId}`);
	}
	return { score: profile.score ?? 0, steamId, userId: profile.userId };
}

const scoreOf = async () => (await ownerOf()).score;

async function newItem(
	name: string,
	type = "Emote",
	quality = "Rare"
): Promise<string> {
	const item = await StoreItemModel.create({
		name,
		price: 100,
		quality,
		type,
	});
	invalidateStoreCatalog();
	return String(item._id);
}

/** A new item and the ids of the player's copies of it. */
async function give(name: string, count: number, steamId = A) {
	const itemId = await newItem(name);
	const { userId } = await ownerOf(steamId);
	const ids = await grantItems({ steamId, userId }, itemId, count);
	return { ids: ids.map(String), itemId };
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/collection?page=${encodeURIComponent(page)}`;

async function read(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page, steamId));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const linesOf = ({ rows }: PlayerMenuScreen) =>
	rows.map(({ id, text }) => [id, text]);

const bodyOf = (action: string, more: Record<string, unknown> = {}) => ({
	action,
	key: crypto.randomUUID(),
	menu: "collection",
	page: "",
	steamId: A,
	...more,
});

const pick = (action: string, more: Record<string, unknown> = {}) =>
	sim.request("POST", "/player-menu", bodyOf(action, more));

async function done(answer: Response) {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

/** The first row of a page that does something, as a player confirms it. */
async function actionOn(page: string) {
	const row = (await read(page)).rows.find(({ kind }) => kind === "act");
	if (!row) {
		throw new Error(`no action on ${page}`);
	}
	return row;
}

const slottedOf = async (steamId = A) =>
	CollectionSlotModel.countDocuments({
		userId: (await ownerOf(steamId)).userId,
	});

const copiesOf = async (itemId: string) =>
	InventoryItemModel.countDocuments({
		itemId,
		userId: (await ownerOf()).userId,
	});

/** Loaded late: the worker reads the env when it is imported. */
async function runJobs() {
	const { runBulkJobs } = await import("../../bulk-jobs/worker");
	await runBulkJobs();
}

describe("the book", () => {
	test("the first page: how full it is, and only sections with items", async () => {
		await give("Wave", 1);
		await newItem("Salute");
		await newItem("Sparks", "Trail");
		const page = await read();
		expect(page).toMatchObject({ site: "/collection", title: "Collection" });
		expect(page.text).toContain("0 of 3 items in your book (0.00%).");
		expect(page.text).toContain("You have 1 item that your book is missing.");
		expect(linesOf(page)).toEqual([
			["ready", "Ready to slot: 1"],
			["auto", "Auto slot"],
			["search", "Search by name"],
			["s:type-emote:1", "0/2 Emotes"],
			["s:type-trail:1", "0/1 Trails"],
		]);
	});

	test("a section shows what can be slotted first, then what is in it", async () => {
		const missing = await newItem("Applause");
		const inBook = await give("Bow", 1);
		const ready = await give("Wave", 1);
		await done(await pick(`slot:${inBook.itemId}:${inBook.ids[0]}`));

		const page = await read("s:type-emote:1");
		expect(page.title).toBe("Collection -> Emotes");
		expect(page.text).toContain("1 of 3 in your book.");
		expect(linesOf(page)).toEqual([
			[`i:${ready.itemId}`, "Slot: Wave"],
			[`i:${inBook.itemId}`, "In book: Bow"],
			[`i:${missing}`, "Missing: Applause"],
		]);
		expect(linesOf(await read("ready"))).toEqual([
			[`i:${ready.itemId}`, "Slot: Wave"],
		]);
	});

	test("a long section has a second page", async () => {
		await StoreItemModel.create(
			Array.from({ length: 51 }, (_, at) => ({
				name: `Emote ${String(at).padStart(2, "0")}`,
				price: 100,
				quality: "Rare",
				type: "Emote",
			}))
		);
		invalidateStoreCatalog();
		const first = await read("s:type-emote:1");
		expect(first.rows).toHaveLength(51);
		expect(first.rows.at(-1)).toMatchObject({
			id: "s:type-emote:2",
			text: "More",
		});
		const second = await read("s:type-emote:2");
		expect(second.rows.map(({ text }) => text)).toEqual(["Missing: Emote 50"]);
		const { status } = await getJson(sim, pathOf("s:type-emote:3"));
		expect(status).toBe(404);
	});

	test("search by a part of the name", async () => {
		const itemId = await newItem("Slow Clap");
		await newItem("Wave");
		const { screen } = await done(await pick("search", { text: " clap " }));
		expect(screen.page).toBe("find:clap");
		expect(linesOf(screen)).toEqual([[`i:${itemId}`, "Missing: Slow Clap"]]);
		expect((await read("find:zzz")).text).toContain("No items found.");
		expect(await codeOf(await pick("search", { text: " " }))).toBe(
			"400 BAD_REQUEST"
		);
	});
});

describe("one item", () => {
	test("slotting moves the copy and pays once, however often it is sent", async () => {
		const { itemId } = await give("Wave", 2);
		const before = await scoreOf();
		const row = await actionOn(`i:${itemId}`);
		expect(row).toMatchObject({ off: false, yes: "Slot it" });
		expect(row.confirm).toContain("You can not use or trade it there");
		expect(row.confirm).toContain(`You get ${RARE_XP} XP.`);

		const { message } = await done(await pick(row.id));
		expect(message).toBe(`Slotted into your book (+${RARE_XP} XP): Rare Wave`);
		const again = await done(await pick(row.id));
		expect(again.message).toBe("This item is already in your collection book.");

		expect(await slottedOf()).toBe(1);
		expect(await copiesOf(itemId)).toBe(1);
		expect(await scoreOf()).toBe(before + RARE_XP);
	});

	test("two confirms at once slot one copy", async () => {
		const { itemId } = await give("Wave", 2);
		const before = await scoreOf();
		const { rows } = await read(`i:${itemId}`);
		expect(rows).toHaveLength(2);
		await Promise.all(rows.map(({ id }) => pick(id)));
		expect(await slottedOf()).toBe(1);
		expect(await copiesOf(itemId)).toBe(1);
		expect(await scoreOf()).toBe(before + RARE_XP);
	});

	test("taken out once; slotting it again pays no XP", async () => {
		const { itemId } = await give("Wave", 1);
		await done(await pick((await actionOn(`i:${itemId}`)).id));
		const score = await scoreOf();

		const out = await actionOn(`i:${itemId}`);
		expect(out).toMatchObject({ text: "Take it out", yes: "Take it out" });
		expect(out.confirm).toContain("slotting it again pays none");
		expect(await done(await pick(out.id))).toMatchObject({
			message: "Back in your backpack: Rare Wave",
			screen: { page: `i:${itemId}` },
		});
		expect(await codeOf(await pick(out.id))).toBe("404 NOT_IN_BOOK");
		expect(await slottedOf()).toBe(0);
		expect(await copiesOf(itemId)).toBe(1);

		const back = await actionOn(`i:${itemId}`);
		expect(back.confirm).toContain("It pays no XP");
		const { message } = await done(await pick(back.id));
		expect(message).toBe("Slotted into your book: Rare Wave");
		expect(await scoreOf()).toBe(score);
	});

	test("a rarity that gives no XP says so, not that it paid before (#5935)", async () => {
		const itemId = await newItem("Relic", "Emote", "Exotic");
		const { userId } = await ownerOf();
		await grantItems({ steamId: A, userId }, itemId, 1);
		const row = await actionOn(`i:${itemId}`);
		expect(row.confirm).toContain("Items of this rarity give no XP.");
		expect(row.confirm).not.toContain("before");
		const { message } = await done(await pick(row.id));
		expect(message).toBe("Slotted into your book: Exotic Relic");
		expect((await actionOn(`i:${itemId}`)).confirm).not.toContain("XP");
	});

	test("an old entry without a copy says why there is nothing to take", async () => {
		const itemId = await newItem("Wave");
		const { steamId, userId } = await ownerOf();
		await CollectionSlotModel.create({ itemId, steamId, userId });
		const page = await read(`i:${itemId}`);
		expect(page.rows).toEqual([]);
		expect(page.text).toContain("there is none to take out");
	});
});

describe("Auto slot", () => {
	test("slots the copies it showed, once, and leaves the last copy", async () => {
		const two = await give("Wave", 2);
		const last = await give("Bow", 1);
		const before = await scoreOf();
		const page = await read("auto");
		expect(page.text).toContain("1 item left alone");
		expect(page.rows.map(({ text }) => text)).toEqual([
			`Slot 1 item: +${RARE_XP} XP`,
			"Rare Wave",
		]);
		const { confirm, id } = await actionOn("auto");
		expect(confirm).toContain(`You get ${RARE_XP} XP.`);

		const started = await done(await pick(id));
		expect(started).toMatchObject({
			message: "Slotting 1 item into your book.",
			screen: { page: "auto" },
		});
		expect((await read("auto")).text).toContain("0 of 1");
		const already = "Your Auto slot was started already.";
		expect((await done(await pick(id))).message).toBe(already);

		await runJobs();
		expect((await done(await pick(id))).message).toBe(already);
		expect(await BulkJobModel.countDocuments({})).toBe(1);
		expect(await slottedOf()).toBe(1);
		expect(await copiesOf(two.itemId)).toBe(1);
		expect(await copiesOf(last.itemId)).toBe(1);
		expect(await scoreOf()).toBe(before + RARE_XP);
		const after = await read("auto");
		expect(after.rows).toEqual([]);
		expect(after.text).toContain("Nothing to slot with these rules.");
	});

	test("refused when the items are no longer the ones shown", async () => {
		await give("Wave", 2);
		const { id } = await actionOn("auto");
		await give("Bow", 2);
		expect(await codeOf(await pick(id))).toBe("409 CONFLICT");
		expect(await BulkJobModel.countDocuments({})).toBe(0);
	});
});

describe("refused", () => {
	test("made up pages and actions, and copies of somebody else", async () => {
		const { ids, itemId } = await give("Wave", 1, B);
		const theirs = `slot:${itemId}:${ids[0]}`;
		expect(await codeOf(await pick(theirs))).toBe("404 ITEM_NOT_FOUND");
		await done(await pick(theirs, { steamId: B }));
		const entry = await CollectionSlotModel.findOne({ itemId }).orFail();
		expect(await codeOf(await pick(`out:${String(entry._id)}`))).toBe(
			"404 NOT_IN_BOOK"
		);
		expect(await slottedOf(B)).toBe(1);

		expect(await codeOf(await pick("slot:all"))).toBe("404 NOT_FOUND");
		expect(await codeOf(await pick(`auto:${NOBODY}`))).toBe("409 CONFLICT");
		const pages = ["nope", "s:nope:1", "s:type-emote:0", `i:${NOBODY}`];
		const answers = await Promise.all(
			pages.map((page) => getJson(sim, pathOf(page)))
		);
		expect(answers.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
	});

	test("too many at once: the website's own counter", async () => {
		const first = await give("Wave", 1);
		const second = await give("Bow", 1);
		await done(await pick(`slot:${first.itemId}:${first.ids[0]}`));
		const { userId } = await ownerOf();
		const key = `inventory.item:u:${String(userId)}`;
		await RateLimitModel.updateOne({ key }, { $set: { count: 240 } });
		const action = `slot:${second.itemId}:${second.ids[0]}`;
		expect(await codeOf(await pick(action))).toBe("429 RATE_LIMITED");
		expect(await slottedOf()).toBe(1);
	});

	test("elsewhere, on a community server and for a banned player", async () => {
		const { ids, itemId } = await give("Wave", 1);
		const action = `slot:${itemId}:${ids[0]}`;
		const elsewhere = await createSimServer(app);
		const read403 = await elsewhere.request("GET", pathOf(""));
		expect(await codeOf(read403)).toBe("403 NOT_PRESENT");
		const pick403 = await elsewhere.request(
			"POST",
			"/player-menu",
			bodyOf(action)
		);
		expect(await codeOf(pick403)).toBe("403 NOT_PRESENT");

		const community = await createSimServer(app, { trust: "community" });
		const refused = await community.request(
			"POST",
			"/player-menu",
			bodyOf(action)
		);
		expect(refused.status).toBe(403);

		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		expect(await codeOf(await pick(action))).toBe("403 FORBIDDEN");
		expect(await slottedOf()).toBe(0);
	});
});
