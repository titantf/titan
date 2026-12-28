// Breeding two pets (#2017): who can, what it costs, that a double request
// pays once, what a trade in the middle does, and that an egg hatches once,
// whatever happened to its parents.
//
// Run: bun test src/services/inventory/pets/breeding.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import type { PetCopy } from "@hype/contracts/pets";
import { petGrownAt } from "@hype/contracts/pets/age";
import { withBattleGenes } from "@hype/contracts/pets/battle-stats";
import { petBreedingPrice, petEggReadyAt } from "@hype/contracts/pets/breeding";
import { PET_FOOD_MAX } from "@hype/contracts/pets/care";
import { type PetGenes, petRarity } from "@hype/contracts/pets/genes";
import { PET_LITTER_LIMIT, petRestsUntil } from "@hype/contracts/pets/rest";
import {
	InventoryItemModel,
	NotificationModel,
	PetBreedingModel,
	ProfileModel,
	TradePostModel,
} from "@hype/db";

import { buyListing, createListing } from "../../market/listings";
import { cancelOffer } from "../../market/trades";
import {
	actor,
	entriesOf,
	makePlayer,
	type Player,
	sendTrade,
	serialOfRow,
	setupHistoryDb,
} from "../history-test-helpers";
import { breedPets, hatchBredEgg, tellReadyEggs } from "./breeding";
import { givePet, TEST_GENES } from "./testing";

setupHistoryDb();

const NOW = new Date("2026-12-26T12:00:00Z");
const READY = petEggReadyAt(NOW);
/** Of two TEST_GENES pets, both Rare. */
const PRICE = petBreedingPrice(TEST_GENES, TEST_GENES);
const CREDITS = 1_000_000;

let player: Player;

beforeEach(async () => {
	player = await makePlayer("breeder", { credits: CREDITS });
});

/** A female and a male of `player`; the fields change both, or one. */
async function couple(
	both: Partial<PetCopy> = {},
	male: Partial<PetCopy> = {}
): Promise<[string, string]> {
	const a = await givePet(player, { gender: "female", ...both });
	const b = await givePet(player, { gender: "male", ...both, ...male });
	return [a.id, b.id];
}

const breed = (petIds: string[], price = PRICE, now = NOW) =>
	breedPets(player, { petIds, price }, now);

const credits = async () =>
	(await ProfileModel.findOne({ userId: player.userId }).lean())?.credits;

const eggs = () => PetBreedingModel.countDocuments({ userId: player.userId });

const copy = async (id: string) =>
	(await InventoryItemModel.findById(id).orFail().lean()).pet;

/** Refused with `code`, and nothing was paid, laid or counted. */
async function refused(petIds: string[], code: string, price = PRICE) {
	const before = await eggs();
	const paid = await credits();
	await expect(breed(petIds, price)).rejects.toMatchObject({ code });
	expect(await eggs()).toBe(before);
	expect(await credits()).toBe(paid);
}

describe("a litter", () => {
	test("costs its price, makes one egg and lets both parents rest", async () => {
		const ids = await couple();
		const { balance, egg } = await breed(ids);
		expect(balance).toBe(CREDITS - PRICE);
		expect(await credits()).toBe(CREDITS - PRICE);
		expect(egg).toMatchObject({
			price: PRICE,
			readyAt: READY.toISOString(),
		});
		expect(egg.parents.map(({ gender }) => gender)).toEqual(["female", "male"]);
		expect(JSON.stringify(egg)).not.toContain("hidden");
		const rested = { litters: 1, restsUntil: petRestsUntil(0, NOW) };
		expect(await copy(ids[0])).toMatchObject(rested);
		expect(await copy(ids[1])).toMatchObject(rested);
	});

	test("the last litter of a pet leaves no rest time, and no litter after it", async () => {
		const ids = await couple({ litters: PET_LITTER_LIMIT - 1 });
		await breed(ids);
		const pet = await copy(ids[0]);
		expect(pet?.litters).toBe(PET_LITTER_LIMIT);
		expect(pet?.restsUntil ?? null).toBeNull();
		await PetBreedingModel.deleteMany({ userId: player.userId });
		await refused(ids, "LITTER_LIMIT");
	});
});

describe("who can't", () => {
	test("one pet, two of one gender, and family", async () => {
		const [a, b] = await couple();
		await refused([a, a], "SAME_PET");
		const other = await givePet(player, { gender: "female" });
		await refused([a, other.id], "SAME_GENDER");
		const young = await givePet(player, {
			gender: "male",
			parents: [await serialOfRow(a), 999_999],
		});
		await refused([a, young.id], "RELATED");
		const half = await givePet(player, {
			gender: "female",
			parents: [999_999, 999_998],
		});
		await refused([half.id, young.id], "RELATED");
		await breed([other.id, b]);
	});

	test("a baby, one that rests, one that is hungry", async () => {
		const later = new Date(NOW.getTime() + 1000);
		await refused(await couple({}, { grownAt: later }), "BABY");
		await refused(await couple({}, { restsUntil: later }), "RESTING");
		await refused(await couple({}, { food: 0 }), "NOT_FED");
		await breed(await couple({ grownAt: NOW, restsUntil: NOW }));
	});

	test("a pet of somebody else", async () => {
		const [a] = await couple();
		const stranger = await makePlayer("stranger");
		const theirs = await givePet(stranger, { gender: "male" });
		await refused([a, theirs.id], "ITEM_NOT_FOUND");
	});

	test("a player who agreed to another price or has too little", async () => {
		const ids = await couple();
		await refused(ids, "PRICE_CHANGED", PRICE - 1);
		await ProfileModel.updateOne(
			{ userId: player.userId },
			{ $set: { credits: PRICE - 1 } }
		);
		await expect(breed(ids)).rejects.toThrow();
		expect(await eggs()).toBe(0);
		expect((await copy(ids[0]))?.litters ?? 0).toBe(0);
	});

	test("a second egg while one waits, also when it is ready", async () => {
		await breed(await couple());
		const others = await couple();
		await refused(others, "BREEDING_BUSY");
		await expect(breed(others, PRICE, READY)).rejects.toMatchObject({
			code: "BREEDING_BUSY",
		});
	});
});

describe("at the same moment", () => {
	test("the same pair asked four times is paid once", async () => {
		const ids = await couple();
		const tries = await Promise.allSettled(
			Array.from({ length: 4 }, () => breed(ids))
		);
		expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
		for (const one of tries.filter((t) => t.status === "rejected")) {
			expect(["BREEDING_BUSY", "RESTING"]).toContain(one.reason.code);
		}
		expect(await eggs()).toBe(1);
		expect(await credits()).toBe(CREDITS - PRICE);
		expect((await copy(ids[0]))?.litters).toBe(1);
	});

	test("two different pairs give one egg", async () => {
		const pairs = [await couple(), await couple()];
		const tries = await Promise.allSettled(pairs.map((ids) => breed(ids)));
		expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
		expect(await eggs()).toBe(1);
		expect(await credits()).toBe(CREDITS - PRICE);
	});

	test("a parent that is put on the market either bred before or did not", async () => {
		const ids = await couple();
		const [bred] = await Promise.allSettled([
			breed(ids),
			createListing(actor(player), ids[0], 500),
		]);
		const paid = bred.status === "fulfilled";
		expect(await eggs()).toBe(paid ? 1 : 0);
		expect(await credits()).toBe(paid ? CREDITS - PRICE : CREDITS);
		expect((await copy(ids[1]))?.litters ?? 0).toBe(paid ? 1 : 0);
	});
});

describe("a trade", () => {
	test("that offers a parent has to be closed first", async () => {
		const ids = await couple();
		const partner = await makePlayer("partner");
		const offer = await sendTrade(player, partner, [ids[0]]);
		await refused(ids, "PET_IN_TRADE");
		await cancelOffer(actor(player), offer);
		await breed(ids);
	});

	test("post with a parent has to be closed first, and the answer says so (#3229)", async () => {
		const { id, itemId } = await givePet(player, { gender: "female" });
		const mate = await givePet(player, { gender: "male" });
		const ids = [id, mate.id];
		const post = await TradePostModel.create({
			code: "petbreed",
			expiresAt: new Date(Date.now() + 86_400_000),
			has: [{ inventoryItemId: id, itemId }],
			slot: 0,
			status: "open",
			steamId: player.steamId,
			userId: player.userId,
		});
		await refused(ids, "PET_IN_TRADE");
		await expect(breed(ids)).rejects.toThrow("trade offer or trade post");
		await TradePostModel.deleteOne({ _id: post._id });
		await breed(ids);
	});

	test("of a parent while the egg waits changes nothing for the egg", async () => {
		const ids = await couple();
		const serial = await serialOfRow(ids[0]);
		const { egg } = await breed(ids);
		const buyer = await makePlayer("buyer", { credits: 100_000 });
		const listing = await createListing(actor(player), ids[0], 500);
		await buyListing(actor(buyer), listing.id);
		await InventoryItemModel.deleteOne({ _id: ids[1] });
		const { pet } = await hatchBredEgg(player, egg.id, READY);
		expect((await copy(pet.id))?.parents).toContain(serial);
		// It rests at its new owner too.
		const sold = await InventoryItemModel.findOne({ serial }).lean();
		expect(String(sold?.userId)).toBe(String(buyer.userId));
		expect(sold?.pet?.restsUntil).toEqual(petRestsUntil(0, NOW) as Date);
	});
});

describe("a bred egg", () => {
	test("keeps the battle rolls its parents show, also of old pets (#3611)", async () => {
		const ids = await couple();
		const { egg } = await breed(ids);
		const pets = await Promise.all(ids.map((id) => copy(id)));
		const row = await PetBreedingModel.findById(egg.id).lean();
		expect(row?.parents.map(({ genes }) => genes)).toEqual(
			pets.map((pet) => withBattleGenes(pet as PetCopy))
		);
		expect(row?.parents[0]?.genes.attack?.shown).toBeGreaterThan(0);
	});

	test("hatches when it is ready, into a baby of its parents", async () => {
		const ids = await couple({}, { generation: 3 });
		const serials = await Promise.all(ids.map((id) => serialOfRow(id)));
		const { egg } = await breed(ids);
		await expect(
			hatchBredEgg(player, egg.id, new Date(READY.getTime() - 1))
		).rejects.toMatchObject({ code: "EGG_NOT_READY" });

		const { pet } = await hatchBredEgg(player, egg.id, READY);
		expect(await copy(pet.id)).toMatchObject({
			born: READY,
			food: PET_FOOD_MAX,
			generation: 4,
			grownAt: petGrownAt(READY),
			name: "",
			parents: serials,
			species: 1,
			xp: 0,
		});
		const serial = await serialOfRow(pet.id);
		const [born] = await entriesOf(serial);
		expect(born).toMatchObject({
			event: "created",
			origin: "craft",
			refId: egg.id,
			refType: "PetBreeding",
		});
		const row = await PetBreedingModel.findById(egg.id).lean();
		expect(row).toMatchObject({ state: "hatched", young: { serial } });
		// The next litter can be paid now, by two that are ready.
		await breed(await couple(), PRICE, READY);
	});

	test("that hatches a first Mythic gives it its title, once (#3775)", async () => {
		player = await makePlayer("mythics", { credits: 10 * CREDITS });
		const genes: PetGenes = {
			...TEST_GENES,
			strength: { hidden: [5, 5], shown: 5 },
		};
		const hatch = async () => {
			const ids = await couple({ genes });
			const { egg } = await breed(ids, petBreedingPrice(genes, genes));
			return await copy((await hatchBredEgg(player, egg.id, READY)).pet.id);
		};
		const young = [await hatch(), await hatch()];
		// Seldom what shows is new, so one of them may be of another rarity.
		const mythics = young.filter(
			(pet) => petRarity(pet?.genes ?? {}) === "Mythic"
		);
		expect(young.flatMap((pet) => pet?.earned ?? [])).toEqual(
			mythics.length > 0 ? ["first-mythic"] : []
		);
		expect(mythics[0]?.earned ?? []).toEqual(
			mythics.length > 0 ? ["first-mythic"] : []
		);
	});

	test("hatches once, also when it is asked four times at once", async () => {
		const { egg } = await breed(await couple());
		const tries = await Promise.allSettled(
			Array.from({ length: 4 }, () => hatchBredEgg(player, egg.id, READY))
		);
		expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
		for (const one of tries.filter((t) => t.status === "rejected")) {
			expect(one.reason.code).toBe("EGG_HATCHED");
		}
		expect(
			await InventoryItemModel.countDocuments({ userId: player.userId })
		).toBe(3);
	});

	test("hatches for the player who paid only", async () => {
		const { egg } = await breed(await couple());
		const stranger = await makePlayer("stranger");
		await expect(hatchBredEgg(stranger, egg.id, READY)).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
	});

	test("is told once when it is ready", async () => {
		await breed(await couple());
		const { signal } = new AbortController();
		expect(await tellReadyEggs(signal, NOW)).toBe(0);
		expect(await tellReadyEggs(signal, READY)).toBe(1);
		expect(await tellReadyEggs(signal, READY)).toBe(0);
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.userId,
				type: "pets.eggReady",
			})
		).toBe(1);
	});
});
