// `!crafting` (titantf/titan#1954): recipes the player can make first, a
// confirm page that names every item, and a craft of exactly those items, once.
//
// Run: bun test src/services/game/player-menus/crafting.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { weaponSlotId } from "@hype/contracts/weapon-loadout";
import {
	BlueprintCraftModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	RateLimitModel,
	StoreItemModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { invalidateStoreCatalog } from "../../inventory/catalog-cache";
import { grantItems } from "../../inventory/items";
import { ensureWeaponKitItems } from "../../inventory/weapon-kit-items";
import { clearCache } from "../../stats/cache";
import {
	A,
	B,
	getJson,
	resetPlayersChat,
	setupPlayersChat,
} from "../players-chat/testing";
import { createSimServer, type SimServer } from "../testing/sim";

/** `legacyId`s of the blueprints (@hype/contracts/blueprint-items). */
const REPAIR = 6100;
const REINFORCE = 6101;
const BULK_REPAIR = 6102;
const BULK_REINFORCE = 6103;

let app: App;
let sim: SimServer;
let defs = 97_000;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await ensureWeaponKitItems();
	invalidateStoreCatalog();
	clearCache("blueprints:");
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

async function grant(legacyId: number, steamId = A): Promise<string> {
	const def = await StoreItemModel.findOne({ legacyId }).orFail();
	const [id] = await grantItems(await ownerOf(steamId), def._id, 1, undefined, {
		cause: { origin: "drop" },
	});
	return String(id);
}

const giveBlueprint = (legacyId = REPAIR) => grant(legacyId);

const GIANT_GUN = {
	attrs: [{ id: 2, value: 1.5 }],
	defindex: 15,
	maxDurability: 900,
	rarity: "Uncommon",
	source: "giant",
};

/** A giant's weapon with `percent` of its durability left. */
async function giveWeapon(
	name: string,
	percent: number,
	more: Record<string, unknown> = {}
): Promise<string> {
	defs += 1;
	await StoreItemModel.create({
		legacyId: defs,
		name,
		price: 0,
		quality: "Uncommon",
		type: "Custom Weapon",
	});
	invalidateStoreCatalog();
	const id = await grant(defs);
	const weapon = { ...GIANT_GUN, durability: percent * 9, title: name };
	await InventoryItemModel.updateOne(
		{ _id: id },
		{ $set: { weapon: { ...weapon, ...more } } }
	);
	return id;
}

async function giveWeapons(count: number): Promise<string[]> {
	const ids: string[] = [];
	for (let at = 1; at <= count; at += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one after the other
		ids.push(await giveWeapon(`Gun ${at}`, at * 5));
	}
	return ids;
}

const pathOf = (page: string) =>
	`/players/${A}/menus/crafting?page=${encodeURIComponent(page)}`;

async function read(page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const pick = (action: string, key = crypto.randomUUID(), server = sim) =>
	server.request("POST", "/player-menu", {
		action,
		key,
		menu: "crafting",
		page: "c:weapon-repair-kit",
		steamId: A,
	});

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

const textsOf = ({ rows }: PlayerMenuScreen) => rows.map(({ text }) => text);

/** The action of the craft row on the confirm page. */
async function craftAction(): Promise<string> {
	const row = (await read("c:weapon-repair-kit")).rows.at(-1);
	expect(row?.kind).toBe("act");
	return row?.id ?? "";
}

/** How many of these copies are still there. */
const left = (ids: readonly string[]) =>
	InventoryItemModel.countDocuments({ _id: { $in: ids } });

const crafts = () => BlueprintCraftModel.countDocuments({});

const favourite = (id: string) =>
	InventoryItemModel.updateOne({ _id: id }, { $set: { favourite: true } });

async function equip(id: string) {
	const copy = await InventoryItemModel.findById(id).orFail();
	await LoadoutSlotModel.create({
		inventoryId: id,
		itemId: copy.itemId,
		preset: 1,
		slot: weaponSlotId(6, 0),
		...(await ownerOf()),
	});
}

async function offer(id: string) {
	const copy = await InventoryItemModel.findById(id).orFail();
	const [me, other] = await Promise.all([ownerOf(), ownerOf(B)]);
	const trade = await TradeOfferModel.create({
		partnerId: other.userId,
		partnerSteamId: other.steamId,
		senderId: me.userId,
		senderSteamId: me.steamId,
		status: "pending",
	});
	await TradeItemModel.create({
		inventoryItemId: id,
		itemId: copy.itemId,
		ownerId: me.userId,
		tradeId: trade._id,
	});
}

describe("the pages", () => {
	test("without parts: every recipe in the website's order", async () => {
		const screen = await read();
		expect(screen).toMatchObject({ site: "/blueprints", title: "Blueprints" });
		expect(textsOf(screen)).toEqual([
			"0 of 4: Repair Kit",
			"0 of 6: Reinforcement Kit",
			"0 of 7: 3 Repair Kits",
			"0 of 11: 3 Reinforcement Kits",
		]);
	});

	test("trade-ups are one row that opens the website", async () => {
		defs += 1;
		await StoreItemModel.create({
			legacyId: defs,
			name: "Test Trail",
			price: 1000,
			quality: "Uncommon",
			type: "Trail",
		});
		invalidateStoreCatalog();
		const { rows } = await read();
		expect(rows).toHaveLength(5);
		expect(rows.at(-1)).toMatchObject({
			id: "/blueprints",
			kind: "site",
			text: "Trade up 10 items (website)",
		});
		const page = pathOf("r:trade-up-common");
		expect(await codeOf(await sim.request("GET", page))).toBe("404 NOT_FOUND");
	});

	test("first what can be made now, then what there is a blueprint for", async () => {
		await giveWeapons(5);
		await giveBlueprint(REINFORCE);
		await giveBlueprint(BULK_REPAIR);
		expect(textsOf(await read())).toEqual([
			"Ready: Reinforcement Kit",
			"6 of 7: 3 Repair Kits",
			"3 of 4: Repair Kit",
			"5 of 11: 3 Reinforcement Kits",
		]);
	});

	test("a recipe says what it needs, what it gives and where to get it", async () => {
		await giveWeapons(2);
		const screen = await read("r:weapon-repair-kit");
		expect(screen).toMatchObject({
			site: "/blueprints/weapon-repair-kit",
			title: "Blueprints -> Repair Kit",
		});
		expect(screen.text).toContain("You get 1 Weapon Repair Kit.");
		expect(screen.text).toContain("The blueprint drops while you play");
		expect(screen.rows.map(({ off, text }) => [text, off])).toEqual([
			["0 of 1 blueprint", true],
			["2 of 3 custom weapons", true],
			["Not enough parts yet", true],
		]);
		// Its confirm page has nothing to confirm yet.
		expect((await read("c:weapon-repair-kit")).page).toBe(
			"r:weapon-repair-kit"
		);
	});

	test("the confirm page names each item, the most worn weapons first", async () => {
		await giveBlueprint();
		await giveWeapon("Good Gun", 100);
		await giveWeapon("Old Gun", 10);
		await giveWeapon("Used Gun", 50);
		await giveWeapon("Fair Gun", 70);
		const screen = await read("c:weapon-repair-kit");
		expect(textsOf(screen)).toEqual([
			"Weapon Repair Kit Blueprint",
			"10% Old Gun",
			"50% Used Gun",
			"70% Fair Gun",
			"Craft Repair Kit",
		]);
		expect(screen.rows.at(-1)).toMatchObject({
			confirm:
				"Used up for good: Weapon Repair Kit Blueprint, 10% Old Gun, 50% Used Gun, 70% Fair Gun. You get 1 Weapon Repair Kit. It costs no credits or gems.",
			kind: "act",
			yes: "Craft",
		});
		const item = await read(screen.rows[1]?.id);
		expect(item.text).toContain("Old Gun (Uncommon)");
		expect(item.text).toContain("Durability left: 90 of 900");
	});

	test.each(["nope", "r:nope", "c:nope", "i:nope", "r:"])(
		"page %p is not there",
		async (page) => {
			const answer = await sim.request("GET", pathOf(page));
			expect(await codeOf(answer)).toBe("404 NOT_FOUND");
		}
	);

	test("another player's item has no page", async () => {
		const id = await grant(REPAIR, B);
		const answer = await sim.request("GET", pathOf(`i:${id}`));
		expect(await codeOf(answer)).toBe("404 NOT_FOUND");
	});
});

describe("items that stay safe", () => {
	test("equipped, favourite, in a trade, very rare and broken ones are never picked", async () => {
		await giveBlueprint();
		await equip(await giveWeapon("Equipped Gun", 5));
		await favourite(await giveWeapon("Favourite Gun", 5));
		await offer(await giveWeapon("Offered Gun", 5));
		await giveWeapon("Exotic Gun", 5, { rarity: "Exotic" });
		await giveWeapon("Legend Gun", 5, { source: "legend" });
		await giveWeapon("Broken Gun", 0, { brokenAt: new Date() });
		const { rows, text } = await read("r:weapon-repair-kit");
		expect(rows[1]?.text).toBe("0 of 3 custom weapons");
		expect(text).toContain("5 more kept safe");

		await giveWeapon("Gun 1", 80);
		await giveWeapon("Gun 2", 90);
		await giveWeapon("Gun 3", 100);
		expect(textsOf(await read("c:weapon-repair-kit")).slice(1, 4)).toEqual([
			"80% Gun 1",
			"90% Gun 2",
			"100% Gun 3",
		]);
	});

	test("one the player named is never picked, however worn it is", async () => {
		await giveBlueprint();
		const named = await giveWeapon("Named Gun", 1);
		await InventoryItemModel.updateOne(
			{ _id: named },
			{ $set: { customName: { at: new Date(), text: "Old Friend" } } }
		);
		await giveWeapons(2);
		expect((await read("r:weapon-repair-kit")).text).toContain(
			"1 more kept safe"
		);
		await giveWeapon("Gun 3", 100);
		expect(textsOf(await read("c:weapon-repair-kit")).slice(1, 4)).toEqual([
			"5% Gun 1",
			"10% Gun 2",
			"100% Gun 3",
		]);
	});

	test("a Shiny one goes in last, and says so", async () => {
		await giveBlueprint();
		const shiny = await giveWeapon("Star Gun", 5);
		await InventoryItemModel.updateOne(
			{ _id: shiny },
			{ $set: { shiny: true } }
		);
		await giveWeapons(2);
		const names = async () =>
			textsOf(await read("c:weapon-repair-kit")).slice(1, 4);
		expect(await names()).toEqual([
			"5% Gun 1",
			"10% Gun 2",
			"5% Shiny Star Gun",
		]);
		await giveWeapon("Gun 3", 100);
		expect(await names()).toEqual(["5% Gun 1", "10% Gun 2", "100% Gun 3"]);
	});

	test.each([
		["was made a favourite", favourite],
		["was equipped", equip],
		["went into a trade offer", offer],
		["is gone", (id: string) => InventoryItemModel.deleteOne({ _id: id })],
		[
			"is more worn",
			(id: string) =>
				InventoryItemModel.updateOne(
					{ _id: id },
					{ $set: { "weapon.durability": 9 } }
				),
		],
	])("refused when an item %s after the confirm page", async (_, change) => {
		const blueprint = await giveBlueprint();
		// With a fourth weapon the recipe can still be made, but not as shown.
		const [first = "", ...others] = await giveWeapons(4);
		const action = await craftAction();
		await change(first);
		expect(await codeOf(await pick(action))).toBe("409 CONFLICT");
		expect(await left([blueprint, ...others])).toBe(4);
		expect(await crafts()).toBe(0);
		// The page as it is now works.
		expect((await pick(await craftAction())).status).toBe(200);
	});
});

describe("crafting", () => {
	test("uses up what the page named, and the same confirm crafts once", async () => {
		const all = [await giveBlueprint(), await giveBlueprint()];
		all.push(...(await giveWeapons(7)));
		const { rows } = await read("c:weapon-repair-kit");
		const usedUp = rows.slice(0, 4).map(({ id }) => id.slice("i:".length));
		const kept = all.filter((id) => !usedUp.includes(id));
		expect(kept).toHaveLength(5);
		const action = rows.at(-1)?.id ?? "";
		const key = crypto.randomUUID();
		const answers = [await pick(action, key), await pick(action, key)];
		expect(answers.map(({ status }) => status)).toEqual([200, 200]);
		const { message, screen } = PlayerMenuActResponse.parse(
			await answers[0]?.json()
		);
		expect(message).toBe("You crafted a Weapon Repair Kit.");
		expect(screen.page).toBe("r:weapon-repair-kit");
		expect(await left(usedUp)).toBe(0);
		expect(await left(kept)).toBe(5);

		// A new confirm of the old page: parts for a second kit are there, but
		// they are not the ones the player said yes to.
		expect(await codeOf(await pick(action))).toBe("409 CONFLICT");
		expect(await left(kept)).toBe(5);
		expect(await crafts()).toBe(1);
	});

	test("two confirms at once craft once", async () => {
		await giveBlueprint();
		await giveBlueprint();
		await giveWeapons(6);
		const action = await craftAction();
		const answers = await Promise.all([pick(action), pick(action)]);
		expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await crafts()).toBe(1);
	});

	test("a list too long for the confirm text is never cut short", async () => {
		await giveBlueprint(BULK_REINFORCE);
		const ids = await giveWeapons(10);
		const { rows } = await read("c:weapon-reinforcement-kit-bulk");
		expect(rows).toHaveLength(12);
		expect(rows.at(-1)).toMatchObject({
			confirm:
				"All 11 items in the list you just saw are used up for good. You get 3 Weapon Reinforcement Kits. It costs no credits or gems.",
			text: "Craft 3 Reinforcement Kits",
		});
		const answer = await pick(rows.at(-1)?.id ?? "");
		const { message } = PlayerMenuActResponse.parse(await answer.json());
		expect(message).toBe("You crafted 3 Weapon Reinforcement Kits.");
		expect(await left(ids)).toBe(0);
	});

	test("refused: made up actions, too many crafts, a player who is elsewhere", async () => {
		await giveBlueprint();
		await giveBlueprint(REINFORCE);
		const ids = await giveWeapons(5);
		const action = await craftAction();
		const mark = action.split(":").at(-1);
		const refusal = async (made: string) => codeOf(await pick(made));
		expect(await refusal("craft:weapon-repair-kit")).toBe("404 NOT_FOUND");
		expect(await refusal(`craft:nope:${mark}`)).toBe("404 NOT_FOUND");
		expect(await refusal(`craft:weapon-reinforcement-kit:${mark}`)).toBe(
			"409 CONFLICT"
		);

		const elsewhere = await createSimServer(app);
		const read403 = await elsewhere.request("GET", pathOf(""));
		const pick403 = await pick(action, crypto.randomUUID(), elsewhere);
		expect(await codeOf(read403)).toBe("403 NOT_PRESENT");
		expect(await codeOf(pick403)).toBe("403 NOT_PRESENT");

		// Crafts on the website count for the same limit.
		const { userId } = await ownerOf();
		const key = `blueprints.craft:u:${String(userId)}`;
		await RateLimitModel.updateOne({ key }, { $set: { count: 30 } });
		expect(await refusal(action)).toBe("429 RATE_LIMITED");
		expect(await left(ids)).toBe(5);
		expect(await crafts()).toBe(0);
	});
});
