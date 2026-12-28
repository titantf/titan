// When a pet without an owner turns up on a server (#3610): after its hours of
// play, one at a time, the same one again after a map change, and the pets that
// players released, with the refusals of a release.
//
// Run: bun test src/services/inventory/pets/strays.test.ts
import { describe, expect, test } from "bun:test";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { STRAY_MINUTES } from "@hype/contracts/pets/strays";
import {
	InventoryItemModel,
	mongoose,
	PetStrayClockModel,
	PetStrayModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { makePlayer, setupHistoryDb } from "../history-test-helpers";
import { setFavourite } from "../items";
import { equipItem } from "../loadout";
import { releasePet } from "./release";
import {
	endStray,
	nextStray,
	type StrayAsk,
	type StrayDraws,
	strayOn,
} from "./strays";
import { givePet } from "./testing";

setupHistoryDb();

const SERVER = new mongoose.Types.ObjectId();
const START = new Date("2026-12-28T12:00:00Z");
const HOUR = 3600;

const DRAWS: StrayDraws = {
	due: () => HOUR,
	rarity: () => "Common",
	released: () => false,
	unusual: () => undefined,
};

/** The server asks `minutes` after the start; its players were active for `active` seconds. */
const ask = (
	minutes: number,
	active: number,
	fields: Partial<StrayAsk> = {},
	draws: Partial<StrayDraws> = {}
) =>
	withTransaction((session) =>
		nextStray(
			{
				activeSeconds: active,
				map: "pl_upward",
				mode: "payload",
				now: new Date(START.getTime() + minutes * 60_000),
				pays: true,
				serverId: SERVER,
				...fields,
			},
			session,
			{ ...DRAWS, ...draws }
		)
	);

describe("a stray", () => {
	test("comes after the hours of play, and stays the same one", async () => {
		expect(await ask(0, 0)).toBeNull();
		expect(await ask(5, HOUR - 1)).toBeNull();
		const stray = await ask(10, 1);
		expect(stray).toMatchObject({
			kind: "stray",
			level: 1,
			name: "",
			rarity: "Common",
			secondsLeft: STRAY_MINUTES * 60,
		});
		const again = await ask(11, 60, { map: "cp_badlands" });
		expect(again).toMatchObject({
			id: stray?.id,
			secondsLeft: (STRAY_MINUTES - 1) * 60,
		});
		expect(await ask(10 + STRAY_MINUTES, 60)).toBeNull();
		expect(await PetStrayModel.countDocuments({ state: "gone" })).toBe(1);
	});

	test("does not come faster than a full server can play", async () => {
		await ask(0, 0);
		// 30 seconds later: at most 100 players were active.
		expect(await ask(0.5, 100 * HOUR)).toBeNull();
		const clock = await PetStrayClockModel.findOne().lean();
		expect(clock?.seconds).toBe(3000);
	});

	test("never comes to Slender Fortress or a server that pays nothing", async () => {
		await ask(0, 0);
		expect(await ask(60, HOUR, { mode: "slender" })).toBeNull();
		expect(await ask(120, HOUR, { map: "sf2_forest" })).toBeNull();
		expect(await ask(180, HOUR, { pays: false })).toBeNull();
		expect(await PetStrayModel.countDocuments()).toBe(0);
	});
});

describe("a released pet", () => {
	test("leaves its owner and turns up with its name and level", async () => {
		const ann = await makePlayer("ann");
		const { id } = await givePet(ann, { name: "Rex" });
		expect(await releasePet(ann, id)).toBe(id);
		expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
		await ask(0, 0);
		const stray = await ask(60, HOUR, {}, { released: () => true });
		expect(stray).toMatchObject({
			kind: "abandoned",
			level: 10,
			name: "Rex",
			rarity: "Rare",
		});
	});

	test("waits for another turn when nobody won it over", async () => {
		const ann = await makePlayer("ann");
		await releasePet(ann, (await givePet(ann)).id);
		await ask(0, 0);
		const first = await ask(60, HOUR, {}, { released: () => true });
		await withTransaction(async (session) => {
			const row = await strayOn(SERVER, session);
			expect(row && (await endStray(row, START, session))).toBe(true);
			// Told twice, it ends once.
			expect(row && (await endStray(row, START, session))).toBe(false);
		});
		const second = await ask(120, HOUR, {}, { released: () => true });
		expect(second?.id).toBe(first?.id ?? "none");
	});

	test("is a stray when none waits", async () => {
		await ask(0, 0);
		const stray = await ask(60, HOUR, {}, { released: () => true });
		expect(stray?.kind).toBe("stray");
	});
});

describe("a pet cannot be released", () => {
	const refused = async (
		ready: (
			player: Awaited<ReturnType<typeof makePlayer>>,
			id: string
		) => unknown,
		code: string,
		fields = {}
	) => {
		const ann = await makePlayer("ann");
		const { id } = await givePet(ann, fields);
		await ready(ann, id);
		await expect(releasePet(ann, id)).rejects.toMatchObject({ code });
		expect(await InventoryItemModel.exists({ _id: id })).not.toBeNull();
		expect(await PetStrayModel.countDocuments()).toBe(0);
	};

	test("while it is worn", () =>
		refused((ann, id) => equipItem(ann, id, 0, PET_SLOT_ID), "PET_WORN"));

	test("while it rests", () =>
		refused(() => null, "RESTING", {
			restsUntil: new Date(Date.now() + 86_400_000),
		}));

	test("as a favourite", () =>
		refused((ann, id) => setFavourite(ann, id, true), "FAVOURITE"));

	test("by somebody else", async () => {
		const ann = await makePlayer("ann");
		const { id } = await givePet(ann);
		await expect(releasePet(await makePlayer("bob"), id)).rejects.toMatchObject(
			{ code: "ITEM_NOT_FOUND" }
		);
	});
});
