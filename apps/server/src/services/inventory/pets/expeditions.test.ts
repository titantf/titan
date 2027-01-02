// Pet expeditions (#3612): pets leave the bag and come home as the same
// copies, a double request pays once, and nothing can be done with a pet that
// is away.
//
// Run: bun test src/services/inventory/pets/expeditions.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import type { PetCopy } from "@hype/contracts/pets";
import { PET_EGG_KEYS } from "@hype/contracts/pets/eggs";
import {
	EXPEDITION_BACK_NOTICE,
	type ExpeditionHours,
	expeditionBackTrip,
} from "@hype/contracts/pets/expeditions";
import {
	InventoryItemModel,
	NotificationModel,
	PetExpeditionModel,
	ProfileModel,
} from "@hype/db";

import { buildAccountExport } from "../../core/account-data/export";
import { accountPlans } from "../../core/account-data/policy";
import { createListing } from "../../market/listings";
import { cancelOffer } from "../../market/trades";
import {
	actor,
	entriesOf,
	lastAgrees,
	makePlayer,
	type Player,
	sendTrade,
	serialOfRow,
	setupHistoryDb,
	whereIs,
} from "../history-test-helpers";
import { myExpeditions } from "./expedition-views";
import {
	callBackTrip,
	collectTrip,
	sendPets,
	tellReturnedPets,
} from "./expeditions";
import { givePet } from "./testing";

setupHistoryDb();

const NOW = new Date("2026-12-28T12:00:00Z");
const after = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

let player: Player;

beforeEach(async () => {
	player = await makePlayer("sender");
});

const pets = async (count: number, fields: Partial<PetCopy> = {}) => {
	const ids: string[] = [];
	for (let at = 0; at < count; at += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each pet takes the next serial
		ids.push((await givePet(player, fields)).id);
	}
	return ids;
};

const send = (petIds: string[], hours: ExpeditionHours = 1) =>
	sendPets(player, { hours, petIds, place: "ctf_2fort" }, NOW);

const credits = async () =>
	(await ProfileModel.findOne({ userId: player.userId }).lean())?.credits;

const refused = (trip: Promise<unknown>, code: string) =>
	expect(trip).rejects.toMatchObject({ code });

const copyOf = async (serial: number) =>
	(await InventoryItemModel.findOne({ serial, userId: player.userId }).lean())
		?.pet;

const fulfilled = (answers: PromiseSettledResult<unknown>[]) =>
	answers.filter(({ status }) => status === "fulfilled").length;

describe("a trip", () => {
	test("takes the pets out of the bag and brings the same ones home", async () => {
		const ids = await pets(2);
		const serials = await Promise.all(ids.map(serialOfRow));
		const { trip } = await send(ids, 4);
		expect(trip.result).toBeNull();
		expect(trip.pets.map(({ serial }) => serial).toSorted()).toEqual(
			serials.toSorted()
		);
		for (const serial of serials) {
			// biome-ignore lint/performance/noAwaitInLoops: one copy at a time
			expect((await whereIs(serial)).location).toBe("bank");
			expect(await lastAgrees(serial)).toBe(true);
		}

		const home = await collectTrip(player, trip.id, after(4));
		const { result } = home.trip;
		expect(result?.log.length).toBeGreaterThan(0);
		expect(result?.credits).toBeGreaterThan(0);
		expect(home.balance).toBe(result?.credits ?? 0);
		expect(await credits()).toBe(home.balance);
		for (const serial of serials) {
			// biome-ignore lint/performance/noAwaitInLoops: one copy at a time
			expect(await copyOf(serial)).toMatchObject({
				food: 60,
				xp: 3000 + (result?.xp ?? 0),
			});
			expect(await lastAgrees(serial)).toBe(true);
			expect((await entriesOf(serial)).at(-1)?.via).toBe("expedition");
		}
	});

	test("keeps what it found to itself until the pets are back", async () => {
		const { trip } = await send(await pets(1));
		const out = await myExpeditions(player.userId, after(0.5));
		expect(out.trips).toMatchObject([{ id: trip.id, result: null }]);
		await refused(
			collectTrip(player, trip.id, after(0.5)),
			"EXPEDITION_NOT_BACK"
		);
		const back = await myExpeditions(player.userId, after(1));
		expect(back.trips[0]?.result).not.toBeNull();
	});

	test("says when an egg was found, once the pets are back (#5982)", async () => {
		const { trip } = await send(await pets(1));
		const foundAt = async (hours: number) =>
			(await myExpeditions(player.userId, after(hours))).eggFoundAt;
		const setEgg = (egg: string | null) =>
			PetExpeditionModel.updateOne(
				{ _id: trip.id },
				{ $set: { "rewards.egg": egg } }
			);
		await setEgg(null);
		expect(await foundAt(1)).toBeNull();
		await setEgg(PET_EGG_KEYS[0]);
		expect(await foundAt(0.5)).toBeNull();
		expect(await foundAt(1)).toBe(trip.returnsAt);
		await collectTrip(player, trip.id, after(1));
		expect(await foundAt(2)).toBe(trip.returnsAt);
	});

	test("is in the player's data file, its result once the pets are back", async () => {
		const { trip } = await send(await pets(1));
		const { name, steamId, userId } = player;
		const rowIn = async (returnsAt: Date) => {
			await PetExpeditionModel.updateOne({ _id: trip.id }, { returnsAt });
			const file = await buildAccountExport(
				{
					createdAt: null,
					name,
					role: "user",
					steamId,
					userId: String(userId),
				},
				accountPlans().filter(
					({ collection }) => collection === "pet_expeditions"
				)
			);
			return Object.keys(file.collections.pet_expeditions?.rows[0] ?? {});
		};
		const result = ["log", "rewards", "success"];
		const out = await rowIn(new Date(Date.now() + 3_600_000));
		expect(out).toContain("place");
		expect(out.filter((field) => result.includes(field))).toEqual([]);
		expect(await rowIn(new Date(Date.now() - 1000))).toEqual(
			expect.arrayContaining(result)
		);
	});

	test("is only for its owner", async () => {
		const other = await makePlayer("other");
		const { trip } = await send(await pets(1));
		await refused(collectTrip(other, trip.id, after(1)), "ITEM_NOT_FOUND");
		await refused(callBackTrip(other, trip.id, after(0.5)), "ITEM_NOT_FOUND");
	});

	test("pays the same after a restart: all of it is in the database", async () => {
		const { trip } = await send(await pets(1));
		const kept = await PetExpeditionModel.findById(trip.id).lean();
		const { trip: home } = await collectTrip(player, trip.id, after(48));
		expect(home.result?.credits).toBe(kept?.rewards.credits ?? -1);
		expect(home.result?.success ?? null).toBe(kept?.success ?? null);
	});
});

describe("double requests", () => {
	test("one pet leaves once", async () => {
		const ids = await pets(1);
		const answers = await Promise.allSettled(
			Array.from({ length: 4 }, () => send(ids))
		);
		expect(fulfilled(answers)).toBe(1);
		expect(
			await PetExpeditionModel.countDocuments({ userId: player.userId })
		).toBe(1);
	});

	test("a trip pays once", async () => {
		const { trip } = await send(await pets(1));
		const answers = await Promise.allSettled(
			Array.from({ length: 4 }, () => collectTrip(player, trip.id, after(1)))
		);
		expect(fulfilled(answers)).toBe(1);
		const kept = await PetExpeditionModel.findById(trip.id).lean();
		expect(await credits()).toBe(kept?.rewards.credits ?? -1);
		await refused(
			collectTrip(player, trip.id, after(1)),
			"EXPEDITION_COLLECTED"
		);
	});

	test("two trips at a time, also when three leave at once", async () => {
		const ids = await pets(3);
		const answers = await Promise.allSettled(ids.map((id) => send([id])));
		expect(fulfilled(answers)).toBeLessThanOrEqual(2);
		const left = ids.length - fulfilled(answers);
		expect(left).toBeGreaterThan(0);
		expect(
			await PetExpeditionModel.countDocuments({ userId: player.userId })
		).toBe(fulfilled(answers));
	});

	test("the third trip waits for a free place", async () => {
		const [a = "", b = "", c = ""] = await pets(3);
		const first = await send([a]);
		await send([b]);
		await refused(send([c]), "EXPEDITION_BUSY");
		await collectTrip(player, first.trip.id, after(1));
		await send([c]);
	});
});

describe("a pet stays home", () => {
	test("when it is a baby, hungry, picked twice or somebody else's", async () => {
		const baby = await pets(1, { grownAt: after(24) });
		await refused(send(baby), "BABY");
		const hungry = await pets(1, { food: 19 });
		await refused(send(hungry, 4), "TOO_HUNGRY");
		await send(hungry, 1);
		const [one = ""] = await pets(1);
		await refused(send([one, one]), "ITEM_NOT_FOUND");
		const other = await makePlayer("other");
		const theirs = await givePet(other);
		await refused(send([theirs.id]), "ITEM_NOT_FOUND");
	});

	test("not when it shows the food it needs, with a part of 1 gone", async () => {
		// Play takes food in parts: 19.8 is stored, and its owner reads 20%.
		const [id = ""] = await pets(1, { food: 19.8 });
		const { trip } = await send([id], 4);
		await callBackTrip(player, trip.id, after(1));
		const row = await InventoryItemModel.findById(id).lean();
		expect(row?.pet?.food).toBe(0);
	});

	test("while a trade offers it", async () => {
		const ids = await pets(1);
		const partner = await makePlayer("partner");
		const offer = await sendTrade(player, partner, ids);
		await refused(send(ids), "PET_IN_TRADE");
		await cancelOffer(actor(player), offer);
		await send(ids);
	});
});

test("a pet that is away cannot be traded or sold", async () => {
	const ids = await pets(1);
	const serial = await serialOfRow(ids[0] ?? "");
	const partner = await makePlayer("partner");
	await send(ids);
	const tries = await Promise.allSettled([
		sendTrade(player, partner, ids),
		createListing(actor(player), ids[0] ?? "", 500),
	]);
	expect(fulfilled(tries)).toBe(0);
	expect((await whereIs(serial)).location).toBe("bank");
});

test("called back early, the pets come home with nothing", async () => {
	const ids = await pets(1);
	const serial = await serialOfRow(ids[0] ?? "");
	const { trip } = await send(ids, 4);
	await callBackTrip(player, trip.id, after(1));
	expect(await credits()).toBe(0);
	expect(await copyOf(serial)).toMatchObject({ food: 60, xp: 3000 });
	await refused(collectTrip(player, trip.id, after(5)), "EXPEDITION_COLLECTED");

	const late = await send(await pets(1));
	await refused(
		callBackTrip(player, late.trip.id, after(1)),
		"EXPEDITION_BACK"
	);
});

test("its owner hears once that the pets are back", async () => {
	const { trip } = await send(await pets(1));
	const { signal } = new AbortController();
	expect(await tellReturnedPets(signal, after(0.5))).toBe(0);
	expect(await tellReturnedPets(signal, after(1))).toBe(1);
	expect(await tellReturnedPets(signal, after(2))).toBe(0);
	const told = await NotificationModel.find({
		recipientId: player.userId,
		type: EXPEDITION_BACK_NOTICE,
	}).lean();
	expect(told).toHaveLength(1);
	// Its Collect button knows the trip.
	expect(
		told.map(({ payload, type }) =>
			expeditionBackTrip({ href: payload?.href ?? null, type })
		)
	).toEqual([trip.id]);
});
