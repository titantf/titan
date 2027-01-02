// The pet stadium from the menu in the game (#6994): a pet goes in, fights, eats
// and comes home with the events of pets_tf2, each of them once.
//
// Run: bun test src/services/game/items/stadiums.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { ITEM_HOLD_MS } from "@hype/contracts/item-hold";
import { PET_FOOD_ITEM_TYPE } from "@hype/contracts/pets";
import {
	PET_FOODS,
	type PetFoodKey,
	petFoodFunction,
} from "@hype/contracts/pets/care";
import { STADIUM } from "@hype/contracts/pets/stadiums";
import {
	InventoryItemModel,
	PetStadiumBattleModel,
	PetStadiumModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import {
	PlayerStadiumResponse,
	STADIUM_CHALLENGE_PETS,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { grantItems } from "../../inventory/items";
import { openServer } from "../../inventory/pets/stadium-testing";
import { givePet } from "../../inventory/pets/testing";
import { TEST_CAUSE } from "../../inventory/testing";
import { playerOf } from "../economy/pet.fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
const MAP = "pl_upward";
const FISH: PetFoodKey = "fishcake";

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"FoundEntry",
		"LoadoutSlot",
		"PetStadium",
		"PetStadiumBattle",
		"PetStadiumDay",
		"PetStadiumReign",
		"StoreItem",
	]);
}, 120_000);

/** `server` with both players on it, whose items are on hold no more. */
async function join(server: SimServer): Promise<void> {
	server.connect(A);
	server.connect(B);
	await server.flush();
	await UserModel.collection.updateMany(
		{},
		{ $set: { createdAt: new Date(Date.now() - 2 * ITEM_HOLD_MS) } }
	);
}

beforeEach(async () => {
	await clearGameDb();
	await openServer([MAP]);
	sim = await createSimServer(app);
	await join(sim);
});

async function send(
	type: string,
	steamId: string,
	payload: Record<string, unknown>,
	server = sim
) {
	const id = server.eventId(
		server.emit(type, steamId, { map: MAP, ...payload }).seq
	);
	return (await server.flush()).results.get(id);
}

const petOf = async (
	steamId: string,
	fields: Parameters<typeof givePet>[1] = {}
) => (await givePet(await playerOf(steamId), fields)).id;

/** `steamId` puts a new pet in; its copy. */
async function enter(steamId: string): Promise<string> {
	const pet = await petOf(steamId);
	expect(await send("items.stadium.place", steamId, { pet })).toMatchObject({
		status: "applied",
	});
	return pet;
}

/** The pets inside lose every fight, and they can be challenged now. */
const weaken = () =>
	PetStadiumModel.updateOne(
		{ map: MAP },
		{
			$set: {
				"pets.$[].stats": { attack: 1, defence: 1, health: 1 },
				protectedUntil: new Date(0),
			},
		}
	);

const stadium = () => PetStadiumModel.findOne({ map: MAP }).lean();

const atHome = async (steamId: string) =>
	InventoryItemModel.countDocuments({
		"pet.species": { $exists: true },
		userId: (await playerOf(steamId)).userId,
	});

async function giveFish(steamId: string, count: number): Promise<void> {
	const item = await StoreItemModel.create({
		function: petFoodFunction(FISH),
		name: PET_FOODS[FISH].name,
		price: 0,
		quality: "Common",
		type: PET_FOOD_ITEM_TYPE,
	});
	await grantItems(await playerOf(steamId), item._id, count, undefined, {
		cause: TEST_CAUSE,
	});
}

/** What the menu of `steamId` reads. */
async function read(steamId: string, map = MAP) {
	const res = await sim.request(
		"GET",
		`/players/${steamId}/stadium?map=${map}`
	);
	expect(res.status).toBe(200);
	return PlayerStadiumResponse.parse(await res.json());
}

test("the limit of a challenge is the one of the rules", () => {
	expect(STADIUM_CHALLENGE_PETS).toBe(STADIUM.challengePets);
});

describe("items.stadium.place", () => {
	test("takes an empty stadium, once, also when it is sent again", async () => {
		const pet = await petOf(A);
		sim.emit("items.stadium.place", A, { map: MAP, pet });
		await sim.flush({ duplicate: true });
		const doc = await stadium();
		expect(doc?.pets.map(({ petId }) => String(petId))).toEqual([pet]);
		expect(await atHome(A)).toBe(0);
	});

	test("says why a pet can't go in, and keeps it at home", async () => {
		const hungry = await petOf(A, { food: STADIUM.foodToEnter - 1 });
		expect(await send("items.stadium.place", A, { pet: hungry })).toMatchObject(
			{ code: "TOO_HUNGRY", status: "rejected" }
		);
		await enter(B);
		const pet = await petOf(A);
		expect(await send("items.stadium.place", A, { pet })).toMatchObject({
			code: "STADIUM_HELD",
		});
		expect(
			await send("items.stadium.place", A, { map: "pl_nowhere", pet })
		).toMatchObject({ code: "STADIUM_NOT_FOUND" });
		expect(await atHome(A)).toBe(2);
	});

	test("is not on a server whose play pays nothing", async () => {
		const idle = await createSimServer(app, { tags: ["idle"] });
		await join(idle);
		const pet = await petOf(A);
		expect(await send("items.stadium.place", A, { pet }, idle)).toMatchObject({
			code: "STADIUM_NOT_FOUND",
			status: "rejected",
		});
		expect(await atHome(A)).toBe(1);
	});
});

describe("items.stadium.challenge", () => {
	test("a win takes the stadium and sends the beaten pet home", async () => {
		await enter(A);
		await weaken();
		const pets = [await petOf(B), await petOf(B)];
		expect(await send("items.stadium.challenge", B, { pets })).toMatchObject({
			result: { rounds: [{ won: true }], won: true },
			status: "applied",
		});
		expect(await atHome(A)).toBe(1);
		expect(await atHome(B)).toBe(1);
		const { userId } = await playerOf(B);
		expect((await stadium())?.holder).toBe(`user:${userId}`);
	});

	test("is fought once, and not in the time it is protected", async () => {
		await enter(A);
		const pets = [await petOf(B)];
		expect(await send("items.stadium.challenge", B, { pets })).toMatchObject({
			code: "STADIUM_PROTECTED",
		});
		await weaken();
		sim.emit("items.stadium.challenge", B, { map: MAP, pets });
		await sim.flush({ duplicate: true });
		expect(await PetStadiumBattleModel.countDocuments()).toBe(1);
	});
});

describe("the pet inside", () => {
	test("eats one food and comes home", async () => {
		await enter(A);
		await PetStadiumModel.updateOne(
			{ map: MAP },
			{ $set: { "pets.0.food": 40 } }
		);
		await giveFish(A, 2);
		const fed = await send("items.stadium.feed", A, { food: FISH });
		expect(fed).toMatchObject({ result: { left: 1 }, status: "applied" });
		expect((await stadium())?.pets[0]?.food).toBeGreaterThan(40);
		expect(await send("items.stadium.feed", B, { food: FISH })).toMatchObject({
			code: "NO_PET_THERE",
		});
		expect(await send("items.stadium.callBack", A, {})).toMatchObject({
			status: "applied",
		});
		expect(await atHome(A)).toBe(1);
		expect((await stadium())?.holder ?? null).toBeNull();
	});
});

describe("GET /players/:steamId64/stadium", () => {
	test("an empty one has room for the pets that are ready", async () => {
		const ready = await petOf(A, { name: "Rex" });
		await petOf(A, { food: 0 });
		const answer = await read(A);
		expect(answer).toMatchObject({
			defenders: [],
			heldSince: 0,
			holder: "",
			own: false,
			room: true,
			stadium: true,
		});
		expect(answer.pets.map(({ state }) => state)).toEqual(["ready", "hungry"]);
		expect(answer.pets[0]).toMatchObject({ copy: ready, name: "Rex" });
		expect((await read(A, "pl_nowhere")).stadium).toBe(false);
	});

	test("the holder and a rival see the same pets, each from their side", async () => {
		await enter(A);
		const mine = await read(A);
		expect(mine).toMatchObject({ own: true, pets: [], room: false });
		expect(mine.defenders.map(({ mine: own }) => own)).toEqual([true]);
		const theirs = await read(B);
		expect(theirs).toMatchObject({ own: false, room: false });
		expect(theirs.holder).toBe(mine.holder);
		expect(theirs.defenders.map(({ mine: own }) => own)).toEqual([false]);
		expect(theirs.protectedUntil).toBeGreaterThan(theirs.heldSince);
	});
});
