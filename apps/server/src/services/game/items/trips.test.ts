// `!pets trip` of the game (#6995): `items.pet.trip.send`, `.again` and
// `.collect`, their refusals, what is sent twice, the chat line when the pets
// are back, and the two reads of the menu.
//
// Run: bun test src/services/game/items/trips.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { PetCopy } from "@hype/contracts/pets";
import {
	EXPEDITION_HOURS,
	EXPEDITION_MAX_CHANCE,
	EXPEDITION_MAX_TRIPS,
	EXPEDITION_MIN_CHANCE,
	expeditionFood,
} from "@hype/contracts/pets/expeditions";
import { InventoryItemModel, PetExpeditionModel } from "@hype/db";
import {
	ITEMS_TRIP_BACK_NOTICE,
	PlayerTripsResponse,
	TripTeamResponse,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { tellReturnedPets } from "../../inventory/pets/expeditions";
import { givePet } from "../../inventory/pets/testing";
import { playerOf } from "../economy/pet.fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
const PLACE = { key: "ctf_2fort", name: "2Fort" };

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests(["FoundEntry", "LoadoutSlot", "StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await PetExpeditionModel.deleteMany({});
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
});

async function run(
	type: "again" | "collect" | "send",
	payload: Record<string, unknown>,
	steamId = A
) {
	const row = sim.emit(`items.pet.trip.${type}`, steamId, payload);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

const pet = async (fields: Partial<PetCopy> = {}) =>
	(await givePet(await playerOf(A), fields)).id;

const send = (pets: string[], place = PLACE.key) =>
	run("send", { hours: 1, pets, place });

/** The newest trip of A. */
async function lastTrip() {
	const trip = await PetExpeditionModel.findOne({ steamId: A })
		.sort({ _id: -1 })
		.lean();
	if (!trip) {
		throw new Error("no trip");
	}
	return trip;
}

/** Its pets came back a second ago. */
async function comeBack() {
	const { _id } = await lastTrip();
	await PetExpeditionModel.updateOne(
		{ _id },
		{ $set: { returnsAt: new Date(Date.now() - 1000) } }
	);
	return String(_id);
}

const petsAtHome = async () =>
	InventoryItemModel.countDocuments({
		pet: { $exists: true },
		userId: (await playerOf(A)).userId,
	});

describe("items.pet.trip.send", () => {
	test("takes the pets out and says when they are back", async () => {
		const answer = await send([await pet(), await pet()]);
		expect(answer).toMatchObject({
			result: { chance: expect.any(Number), place: PLACE.name },
			status: "applied",
		});
		const returnsIn = (await lastTrip()).returnsAt.getTime() - Date.now();
		expect(returnsIn).toBeGreaterThan(3_500_000);
		expect(returnsIn).toBeLessThanOrEqual(3_600_000);
		expect(await petsAtHome()).toBe(0);
	});

	test("sent twice, it is one trip", async () => {
		sim.emit("items.pet.trip.send", A, {
			hours: 1,
			pets: [await pet()],
			place: PLACE.key,
		});
		await sim.flush({ duplicate: true });
		expect(await PetExpeditionModel.countDocuments()).toBe(1);
	});

	test("a refusal says why and keeps the pets at home", async () => {
		const hungry = await pet({ food: 1 });
		expect(await send([hungry])).toMatchObject({
			code: "TOO_HUNGRY",
			status: "rejected",
		});
		expect(await send([await pet()], "ctf_no_such_map")).toMatchObject({
			code: "EXPEDITION_CLOSED",
			status: "rejected",
		});
		expect(
			await run("send", { hours: 1, pets: [hungry], place: PLACE.key }, B)
		).toMatchObject({ code: "ITEM_NOT_FOUND", status: "rejected" });
		expect(await petsAtHome()).toBe(2);
	});

	test("no more trips at once than on the website", async () => {
		for (let at = 0; at < EXPEDITION_MAX_TRIPS; at += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one trip after the other
			expect(await send([await pet()])).toMatchObject({ status: "applied" });
		}
		expect(await send([await pet()])).toMatchObject({
			code: "EXPEDITION_BUSY",
			status: "rejected",
		});
	});
});

describe("items.pet.trip.collect", () => {
	test("brings the pets home with what they found, once", async () => {
		await send([await pet()]);
		const out = String((await lastTrip())._id);
		expect(await run("collect", { trip: out })).toMatchObject({
			code: "EXPEDITION_NOT_BACK",
			status: "rejected",
		});
		const trip = await comeBack();
		expect(await run("collect", { trip }, B)).toMatchObject({
			status: "rejected",
		});
		expect(await run("collect", { trip })).toMatchObject({
			result: {
				credits: expect.any(Number),
				found: expect.any(String),
				place: PLACE.name,
				success: expect.any(Boolean),
				xp: expect.any(Number),
			},
			status: "applied",
		});
		expect(await petsAtHome()).toBe(1);
		expect(await run("collect", { trip })).toMatchObject({
			code: "EXPEDITION_COLLECTED",
			status: "rejected",
		});
		expect(await petsAtHome()).toBe(1);
	});
});

describe("items.pet.trip.again", () => {
	test("sends the same pets to the same map", async () => {
		await send([await pet({ food: 100 })]);
		const trip = await comeBack();
		expect(await run("again", { trip })).toMatchObject({
			code: "EXPEDITION_NOT_COLLECTED",
			status: "rejected",
		});
		await run("collect", { trip });
		expect(await run("again", { trip })).toMatchObject({
			result: { place: PLACE.name },
			status: "applied",
		});
		expect(await PetExpeditionModel.countDocuments()).toBe(2);
		expect(await petsAtHome()).toBe(0);
	});
});

test("a player on a server is told once that the pets are back", async () => {
	await send([await pet()]);
	await comeBack();
	const { signal } = new AbortController();
	expect(await tellReturnedPets(signal)).toBe(1);
	const heard = async () => {
		const res = await sim.request("POST", "/players:revs", {
			steamIds: [A, B],
		});
		return ((await res.json()) as { notices?: unknown[] }).notices ?? [];
	};
	expect(await heard()).toMatchObject([
		{ data: { place: PLACE.name }, kind: ITEMS_TRIP_BACK_NOTICE, steamId: A },
	]);
	expect(await heard()).toEqual([]);
});

describe("the reads of the menu", () => {
	async function trips() {
		const res = await sim.request("GET", `/players/${A}/pets/trips`);
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(PlayerTripsResponse.parse(body) as unknown).toEqual(body);
		return PlayerTripsResponse.parse(body);
	}

	test("the open maps, then the trip, then the same team again", async () => {
		const none = await trips();
		expect(none).toMatchObject({
			again: null,
			free: EXPEDITION_MAX_TRIPS,
			hours: [...EXPEDITION_HOURS],
			trips: [],
		});
		expect(none.places).toContainEqual(
			expect.objectContaining({ daily: false, ...PLACE })
		);
		expect(none.places.filter(({ daily }) => daily)).toHaveLength(3);

		await send([await pet({ name: "Rex" }), await pet({ name: "Tuna" })]);
		const [out] = (await trips()).trips;
		expect(out).toMatchObject({ place: PLACE.name });
		expect(out?.pets).toContain("Rex");
		expect(out?.pets).toContain("Tuna");
		expect(out?.secondsLeft).toBeGreaterThan(3500);

		const trip = await comeBack();
		const back = await trips();
		expect(back.trips).toMatchObject([{ id: trip, secondsLeft: 0 }]);
		expect(back.free).toBe(EXPEDITION_MAX_TRIPS - 1);

		await run("collect", { trip });
		expect(await trips()).toMatchObject({
			again: { hours: 1, id: trip, place: PLACE.name },
			free: EXPEDITION_MAX_TRIPS,
			trips: [],
		});
	});

	test("the pets that can go first, then why the others stay", async () => {
		const weak = await pet({ name: "Weak", xp: 0 });
		const strong = await pet({ name: "Strong" });
		const hungry = await pet({ food: 1, name: "Hungry" });
		const res = await sim.request(
			"GET",
			`/players/${A}/pets/trips/team?hours=1&place=${PLACE.key}`
		);
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(TripTeamResponse.parse(body) as unknown).toEqual(body);
		const team = TripTeamResponse.parse(body);
		expect(team).toMatchObject({
			food: expeditionFood(1),
			maxChance: EXPEDITION_MAX_CHANCE,
			minChance: EXPEDITION_MIN_CHANCE,
		});
		expect(team.pets.map(({ copy, stays }) => [copy, stays])).toEqual([
			[strong, ""],
			[weak, ""],
			[hungry, "hungry"],
		]);
		expect(team.pets[0]?.adds).toBeGreaterThan(team.pets[1]?.adds ?? 0);
	});

	test("no such map or length is a 404", async () => {
		const paths = ["hours=1&place=ctf_no_such_map", "hours=2&place=ctf_2fort"];
		const answers = await Promise.all(
			paths.map((query) =>
				sim.request("GET", `/players/${A}/pets/trips/team?${query}`)
			)
		);
		expect(answers.map(({ status }) => status)).toEqual([404, 404]);
	});
});
