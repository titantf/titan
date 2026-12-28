// The TF2 loadouts as the game server reads and picks them (#1726).
//
// Run: bun test src/services/game/items/tf2-loadouts.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { titanTauntDefindex } from "@hype/contracts/taunts";
import type { Loadout } from "@hype/contracts/tf2-creations/loadout";
import { weaponSlotId } from "@hype/contracts/weapon-loadout";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	StoreItemModel,
	Tf2ActiveLoadoutModel,
	Tf2CreationModel,
	Tf2LoadoutKillsModel,
} from "@hype/db";
import {
	TF2_LOADOUT_LIST_MAX,
	type Tf2LoadoutsResponse,
	type Tf2SavedLoadoutsResponse,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearFlagsCache, setFlag } from "../../core/flags";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
const SOLDIER = 3;

let app: App;
let sim: SimServer;
let userId: string;

beforeAll(async () => {
	app = await setupGameTests([
		"LoadoutSlot",
		"StoreItem",
		"Tf2ActiveLoadout",
		"Tf2Creation",
		"Tf2LoadoutKills",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await Promise.all([
		Tf2ActiveLoadoutModel.deleteMany({}),
		Tf2CreationModel.deleteMany({}),
		Tf2LoadoutKillsModel.deleteMany({}),
	]);
	clearFlagsCache();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	userId = String(profile?.userId);
});

type Items = Loadout["Payload"]["items"];

let made = 0;
async function saved(
	items: Items,
	{ name = "Fancy", owner = userId, tfClass = "soldier" } = {}
): Promise<string> {
	made += 1;
	const slug = `Loadout${String(made).padStart(3, "0")}`;
	await Tf2CreationModel.create({
		kind: "loadout",
		name,
		payload: { class: tfClass, held: "primary", items, schemaVersion: 1 },
		slug,
		userId: owner,
		visibility: "private",
	});
	return slug;
}

const pick = (slug: string | null, classType = SOLDIER, steamId = A) =>
	sim.request("POST", "/tf2-loadout", { classType, slug, steamId });

async function worn(): Promise<Tf2LoadoutsResponse> {
	const res = await sim.request("GET", `/players/${A}/tf2-loadouts`);
	expect(res.status).toBe(200);
	return (await res.json()) as Tf2LoadoutsResponse;
}

const NOTHING = {
	australium: false,
	counters: [],
	festive: false,
	keptWeapon: false,
	kills: 0,
	killstreak: 0,
	killstreaker: 0,
	paint: 0,
	paint2: 0,
	parts: [],
	place: 0,
	quality: -1,
	sheen: 0,
	skin: 0,
	spells: [],
	style: -1,
	titanTaunt: "",
	unusual: 0,
	wear: 0,
};

describe("the TF2 loadout in game", () => {
	test("every item has every field", async () => {
		const slug = await saved([
			{
				defindex: 18,
				killstreak: 3,
				killstreaker: 2002,
				sheen: 1,
				skin: 3,
				slot: "primary",
				spells: ["exorcism", "squash-rockets"],
				unusual: 701,
				wear: 1,
			},
			{ defindex: 10, slot: "secondary" },
			{
				defindex: 378,
				paint: 0xb8_38_3b,
				slot: "cosmetic",
				spells: ["die-job"],
				style: 0,
				unusual: 13,
			},
			{ defindex: 167, slot: "taunt", unusual: 3001 },
		]);
		expect(await worn()).toEqual({ enabled: true, loadouts: [] });
		const answer = await pick(slug);
		expect(answer.status).toBe(200);
		const now = await worn();
		expect(await answer.json()).toEqual(now);
		expect(now).toEqual({
			enabled: true,
			loadouts: [
				{
					classType: SOLDIER,
					items: [
						{
							...NOTHING,
							defindex: 18,
							killstreak: 3,
							killstreaker: 2002,
							sheen: 1,
							skin: 3,
							slot: "primary",
							spells: [
								{ attribute: 1009, value: 1 },
								{ attribute: 1007, value: 1 },
							],
							unusual: 701,
							wear: 1,
						},
						{ ...NOTHING, defindex: 10, slot: "secondary" },
						{
							...NOTHING,
							defindex: 378,
							paint: 0xb8_38_3b,
							paint2: 0x58_85_a2,
							slot: "cosmetic",
							spells: [{ attribute: 1004, value: 0 }],
							style: 0,
							unusual: 13,
						},
						{
							...NOTHING,
							defindex: 167,
							place: 1,
							slot: "taunt",
							unusual: 3001,
						},
					],
					name: "Fancy",
					pools: [],
					random: [],
					slug,
				},
			],
		});
		// Looks only: no Titan item was made.
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
	});

	test("gold is gold: an Australium by its twin's number, the pan by its style", async () => {
		const slug = await saved([
			{ australium: true, defindex: 18, slot: "primary" },
			{ australium: true, defindex: 10, slot: "secondary" },
			{ defindex: 1071, slot: "melee" },
		]);
		expect((await pick(slug)).status).toBe(200);
		expect((await worn()).loadouts[0]?.items).toEqual([
			{
				...NOTHING,
				australium: true,
				defindex: 205,
				slot: "primary",
				style: 1,
			},
			{ ...NOTHING, defindex: 10, slot: "secondary" },
			{ ...NOTHING, defindex: 1071, slot: "melee", style: 0 },
		]);
	});

	test("a Festive stock weapon goes by its twin's number, which has the lights", async () => {
		const slug = await saved([
			{ defindex: 18, festive: true, slot: "primary" },
			{ defindex: 10, slot: "secondary" },
		]);
		expect((await pick(slug)).status).toBe(200);
		expect((await worn()).loadouts[0]?.items).toEqual([
			{ ...NOTHING, defindex: 205, festive: true, slot: "primary" },
			{ ...NOTHING, defindex: 10, slot: "secondary" },
		]);
	});

	test("any quality on any item, as TF2's number", async () => {
		const slug = await saved([
			{ defindex: 18, quality: "collectors", slot: "primary" },
			{ defindex: 10, quality: "normal", slot: "secondary" },
			{ defindex: 378, quality: "strange", slot: "cosmetic", unusual: 13 },
			{ defindex: 167, quality: "vintage", slot: "taunt" },
		]);
		expect((await pick(slug)).status).toBe(200);
		expect((await worn()).loadouts[0]?.items).toEqual([
			{ ...NOTHING, defindex: 18, quality: 14, slot: "primary" },
			{ ...NOTHING, defindex: 10, quality: 0, slot: "secondary" },
			{
				...NOTHING,
				counters: [{ count: 0, type: 64 }],
				defindex: 378,
				quality: 11,
				slot: "cosmetic",
				unusual: 13,
			},
			{ ...NOTHING, defindex: 167, place: 1, quality: 3, slot: "taunt" },
		]);
	});

	test("the taunts by their slot; a Titan taunt goes with its last copy", async () => {
		const item = await StoreItemModel.create({
			function: "fistpump",
			legacyId: 7611,
			name: "Taunt: Fist Pump",
			price: 0,
			quality: "Rare",
			type: "Taunt",
		});
		const copy = await InventoryItemModel.create({
			itemId: item._id,
			steamId: A,
			userId,
		});
		const numberOf = (taunt: string) => titanTauntDefindex(taunt) ?? -1;
		const slug = await saved([
			{ defindex: numberOf("jacks"), place: 5, slot: "taunt" },
			{ defindex: numberOf("fistpump"), place: 2, slot: "taunt" },
			{ defindex: 167, slot: "taunt" },
			{ defindex: 18, slot: "primary" },
		]);
		expect((await pick(slug)).status).toBe(200);
		const rocket = { ...NOTHING, defindex: 18, slot: "primary" as const };
		const highFive = {
			...NOTHING,
			defindex: 167,
			place: 1,
			slot: "taunt" as const,
		};
		expect((await worn()).loadouts[0]?.items).toEqual([
			rocket,
			highFive,
			{
				...NOTHING,
				defindex: 1157,
				place: 2,
				slot: "taunt",
				titanTaunt: "fistpump",
			},
		]);
		await InventoryItemModel.deleteOne({ _id: copy._id });
		expect((await worn()).loadouts[0]?.items).toEqual([rocket, highFive]);
	});

	test("a Strange weapon counts the kills made with it, by its number in the game", async () => {
		const slug = await saved([
			{ australium: true, defindex: 18, quality: "strange", slot: "primary" },
			{ defindex: 10, slot: "secondary" },
			{ defindex: 6, quality: "strange", slot: "melee" },
		]);
		expect((await pick(slug)).status).toBe(200);
		const kill = (strangeWeapon?: number) => ({
			assister: null,
			killer: { class: SOLDIER, steamId: A, team: 2, x: 0, y: 0 },
			...(strangeWeapon !== undefined && { strangeWeapon }),
			victim: { class: 1, steamId: B, team: 3, x: 0, y: 0 },
		});
		sim.connect(B);
		sim.emit("maps.kills", null, {
			kills: [kill(205), kill(205), kill()],
			map: "koth_viaduct",
		});
		await sim.flush();
		// Robots are apart from kills on players (#1911).
		sim.emit("items.loadout.count", A, {
			counts: [{ add: 35, defindex: 205, type: 39 }],
		});
		await sim.flush();
		// Another player's count is theirs.
		await Tf2LoadoutKillsModel.create({
			defindex: 6,
			kills: 50,
			userId: "a".repeat(24),
		});
		expect(
			(await worn()).loadouts[0]?.items.map(({ defindex, kills, parts }) => [
				defindex,
				kills,
				parts,
			])
		).toEqual([
			[205, 2, [{ count: 35, type: 39 }]],
			[10, 0, []],
			[6, 0, [{ count: 0, type: 39 }]],
		]);
	});

	test("a Strange item has what it counts by itself, the main counter first", async () => {
		const slug = await saved([
			{ defindex: 132, quality: "strange", slot: "melee" },
			{ defindex: 129, quality: "strange", slot: "secondary" },
			{ defindex: 378, quality: "strange", slot: "cosmetic" },
			{ defindex: 18, slot: "primary" },
		]);
		expect((await pick(slug)).status).toBe(200);
		const count = (defindex: number, type: number, add: number) => ({
			add,
			defindex,
			type,
		});
		sim.emit("items.loadout.count", A, {
			counts: [count(129, 51, 4), count(378, 64, 210)],
		});
		await sim.flush();
		await Tf2LoadoutKillsModel.create({ defindex: 132, kills: 12, userId });
		expect(
			(await worn()).loadouts[0]?.items.map(({ counters, kills, parts }) => [
				counters,
				kills,
				parts,
			])
		).toEqual([
			// Heads Taken are the kills; a banner makes none, so it counts no robots.
			[[{ count: 12, type: 6 }], 12, [{ count: 0, type: 39 }]],
			[[{ count: 4, type: 51 }], 0, []],
			[[{ count: 210, type: 64 }], 0, []],
			[[], 0, []],
		]);
	});

	test("a Strange weapon has the parts its owner picked, in their order", async () => {
		const slug = await saved([
			{
				defindex: 18,
				parts: [82, 39, 21],
				quality: "strange",
				slot: "primary",
			},
			{ defindex: 10, parts: [], quality: "strange", slot: "secondary" },
		]);
		expect((await pick(slug)).status).toBe(200);
		await Tf2LoadoutKillsModel.create({
			counts: { "21": 7, "40": 9, "82": 4200 },
			defindex: 18,
			kills: 12,
			userId,
		});
		expect((await worn()).loadouts[0]?.items).toMatchObject([
			{
				kills: 12,
				parts: [
					{ count: 4200, type: 82 },
					{ count: 0, type: 39 },
					{ count: 7, type: 21 },
				],
			},
			{ kills: 0, parts: [] },
		]);
	});

	test("a kept MvM weapon in the active preset wins its slot", async () => {
		await pick(await saved([{ defindex: 18, slot: "primary" }]));
		const row = sim.emit("items.weapon.keep", A, {
			attrs: [{ id: 2, value: 1.5 }],
			classType: SOLDIER,
			defindex: 18,
			entityClass: "tf_weapon_rocketlauncher",
			slot: 0,
			source: "giant",
			title: "Giant Soldier's Rocket Launcher",
		});
		const { results } = await sim.flush();
		const kept = results.get(sim.eventId(row.seq))?.result as
			| { inventoryId: string }
			| undefined;
		const inventoryId = kept?.inventoryId;
		expect((await worn()).loadouts[0]?.items[0]?.keptWeapon).toBe(false);
		const copy = await InventoryItemModel.findById(inventoryId).lean();
		await LoadoutSlotModel.create({
			inventoryId,
			itemId: copy?.itemId,
			preset: 0,
			slot: weaponSlotId(SOLDIER, 0),
			steamId: A,
			userId,
		});
		expect((await worn()).loadouts[0]?.items[0]?.keptWeapon).toBe(true);
	});

	test("the list has only this class, the worn one marked", async () => {
		const first = await saved([], { name: "First" });
		const second = await saved([], { name: "Second" });
		await saved([], { name: "Scout", tfClass: "scout" });
		await pick(first);
		const list = async () => {
			const path = `/players/${A}/tf2-loadouts/saved?classType=${SOLDIER}`;
			const res = await sim.request("GET", path);
			return ((await res.json()) as Tf2SavedLoadoutsResponse).loadouts;
		};
		expect(await list()).toEqual([
			{ active: false, name: "Second", slug: second },
			{ active: true, name: "First", slug: first },
		]);
		// Also when more than fit were edited later (#4288).
		const max = TF2_LOADOUT_LIST_MAX;
		await Promise.all(Array.from({ length: max }, () => saved([])));
		const full = await list();
		expect(full).toHaveLength(max);
		expect(full.at(-1)).toEqual({ active: true, name: "First", slug: first });
		const bad = await sim.request(
			"GET",
			`/players/${A}/tf2-loadouts/saved?classType=10`
		);
		expect(bad.status).toBe(400);
	});

	test("each preset wears its own", async () => {
		await pick(await saved([], { name: "In A" }));
		const use = (preset: number) =>
			ProfileModel.updateOne(
				{ userId },
				{ $set: { "gameSettings.loadoutPreset": preset } }
			);
		await use(1);
		expect((await worn()).loadouts).toEqual([]);
		await pick(await saved([], { name: "In B" }));
		expect((await worn()).loadouts).toMatchObject([{ name: "In B" }]);
		await use(0);
		expect((await worn()).loadouts).toMatchObject([{ name: "In A" }]);
	});

	test("null goes back to the player's own items", async () => {
		await pick(await saved([]));
		expect(await (await pick(null)).json()).toEqual({
			enabled: true,
			loadouts: [],
		});
	});

	test("another class's, another player's and an unknown one are refused", async () => {
		const scout = await saved([], { tfClass: "scout" });
		expect((await pick(scout)).status).toBe(409);
		const theirs = await saved([], { owner: "a".repeat(24) });
		expect((await pick(theirs)).status).toBe(404);
		expect((await pick("AAAAAAAAAA")).status).toBe(404);
		// Not on this server.
		expect((await pick(null, SOLDIER, B)).status).toBeGreaterThan(399);
		expect((await worn()).loadouts).toEqual([]);
	});

	test("switched off everywhere, the game gives nothing", async () => {
		await pick(await saved([{ defindex: 18, slot: "primary" }]));
		await setFlag("wearLoadouts", false, userId);
		expect(await worn()).toEqual({ enabled: false, loadouts: [] });
		await setFlag("wearLoadouts", true, userId);
		expect((await worn()).loadouts).toHaveLength(1);
	});
});
