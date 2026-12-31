// The pet boards (#2592): the order of each, one row a player, and who is left
// out: private players, presents nobody opened and, by odds, adopted pets.
//
// Run: bun test src/services/inventory/pets/leaderboard.test.ts
import { describe, expect, test } from "bun:test";
import { petOneIn } from "@hype/contracts/pets/boards";
import { EGG_SPECIES } from "@hype/contracts/pets/species";
import { ProfileModel, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { acceptOffer } from "../../market/trades";
import { wrapItem } from "../gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "../gift-wrap-item";
import {
	actor,
	giveCopy,
	makePlayer,
	type Player,
	sendTrade,
	setupHistoryDb,
} from "../history-test-helpers";
import { grantItems } from "../items";
import { TEST_CAUSE } from "../testing";
import { sendPets } from "./expeditions";
import {
	computePetBoards,
	PETS_BOARD_REFRESH_MS,
	readPetBoards,
	refreshPetBoards,
} from "./leaderboard";
import { ensureAdoptedPetDef } from "./pet-def";
import { givePet, TEST_GENES, testPet } from "./testing";

setupHistoryDb();

const BURNING_FLAMES = 13;
const [SEAL, OTHER] = EGG_SPECIES;

/** The genes of a pet of this rarity: its place in PET_RARITIES. */
const strength = (shown: number) => ({
	...TEST_GENES,
	strength: { hidden: [0, 0] as [number, number], shown },
});
const COMMON = strength(0);
const MYTHIC = strength(5);

const names = (rows: { player: { name: string } }[]) =>
	rows.map(({ player }) => player.name);

async function giveAdopted(player: Player) {
	if (!SEAL) {
		throw new Error("no species");
	}
	await withTransaction(async (session) => {
		const def = await ensureAdoptedPetDef(SEAL, session);
		await grantItems(player, def._id, 1, session, {
			cause: TEST_CAUSE,
			pet: testPet({ genes: COMMON }),
		});
	});
}

describe("the pet boards", () => {
	test("highest pet: one row a player, most XP first, then the older pet", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const cat = await makePlayer("cat");
		await givePet(ann, { name: "Low", xp: 10 });
		await givePet(ann, { name: "High", xp: 500 });
		await givePet(bob, { xp: 3000 });
		await givePet(cat, { xp: 500 });
		const { level } = await computePetBoards();
		expect(names(level)).toEqual(["bob", "ann", "cat"]);
		expect(level.map(({ rank }) => rank)).toEqual([1, 2, 3]);
		expect(level[0]?.level).toBe(10);
		expect(level[1]).toMatchObject({
			pet: { name: "High", rarity: "Rare", speciesName: "Seal" },
			xp: 500,
		});
	});

	test("a pet on an expedition keeps its place", async () => {
		const ann = await makePlayer("ann");
		const { id } = await givePet(ann, { name: "Away", xp: 3000 });
		await givePet(ann, { name: "Home", xp: 10 });
		await sendPets(
			ann,
			{ hours: 1, petIds: [id], place: "ctf_2fort" },
			new Date("2026-12-28T12:00:00Z")
		);
		const { level } = await computePetBoards();
		expect(level).toHaveLength(1);
		expect(level[0]).toMatchObject({ pet: { name: "Away" }, xp: 3000 });
	});

	test("most species: a second pet of one adds nothing, a traded one stays", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		await givePet(ann);
		const { id } = await givePet(ann, { species: OTHER?.id });
		await givePet(bob);
		await givePet(bob, { genes: MYTHIC });
		const before = await computePetBoards();
		expect(before.species.map(({ found }) => found)).toEqual([2, 1]);
		expect(names(before.species)).toEqual(["ann", "bob"]);
		expect(before.speciesTotal).toBe(EGG_SPECIES.length);

		await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
		const after = await computePetBoards();
		expect(after.species.map(({ found }) => found)).toEqual([2, 2]);
	});

	test("rarest pet: by the odds of its rarity and effect", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const cat = await makePlayer("cat");
		await givePet(ann, { genes: COMMON, xp: 3000 });
		await givePet(ann, { genes: MYTHIC, xp: 0 });
		await givePet(bob, { genes: COMMON }, BURNING_FLAMES);
		await giveAdopted(cat);
		const { level, rarest } = await computePetBoards();
		expect(names(rarest)).toEqual(["bob", "ann"]);
		expect(rarest.map(({ oneIn }) => oneIn)).toEqual([200, 167]);
		expect(rarest[0]?.pet.unusual?.id).toBe(BURNING_FLAMES);
		// The adopted pet still counts by its level.
		expect(names(level)).toContain("cat");
	});

	test("leaves out private players", async () => {
		const open = await makePlayer("open");
		const hidden = await makePlayer("hidden", { privateProfile: true });
		const vault = await makePlayer("vault");
		await ProfileModel.updateOne(
			{ userId: vault.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		for (const player of [hidden, vault, open]) {
			// biome-ignore lint/performance/noAwaitInLoops: one grant after another
			await givePet(player);
		}
		const { level, rarest, species } = await computePetBoards();
		for (const board of [level, rarest, species]) {
			expect(names(board)).toEqual(["open"]);
			expect(board[0]?.rank).toBe(1);
		}
	});

	test("a present nobody opened is on no board of its new owner", async () => {
		await ensureGiftWrapItem();
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const { id } = await givePet(ann);
		const paper = await StoreItemModel.findOne({
			legacyId: GIFT_WRAP_ID,
		}).orFail();
		await giveCopy(ann, paper._id);
		await wrapItem(ann, id);
		await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
		const { level, rarest, species } = await computePetBoards();
		expect(level).toEqual([]);
		expect(rarest).toEqual([]);
		expect(names(species)).toEqual(["ann"]);
	});

	test("the job stores the boards and works them out again after an hour", async () => {
		const now = new Date("2027-01-02T15:00:00.000Z");
		expect(await readPetBoards(now)).toMatchObject({ level: [], species: [] });
		await givePet(await makePlayer("ann"));
		expect(await refreshPetBoards(now)).toMatchObject({
			refreshed: true,
			rows: 3,
		});
		await givePet(await makePlayer("bob"));
		const soon = new Date(now.getTime() + PETS_BOARD_REFRESH_MS - 1);
		expect((await refreshPetBoards(soon)).refreshed).toBe(false);
		expect((await readPetBoards(soon)).level).toHaveLength(1);
		const later = new Date(now.getTime() + PETS_BOARD_REFRESH_MS);
		expect((await refreshPetBoards(later)).refreshed).toBe(true);
		expect((await readPetBoards(later)).level).toHaveLength(2);
	});

	test("a player who hides after the job leaves the stored boards at once", async () => {
		const now = new Date("2027-01-02T15:00:00.000Z");
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		await givePet(ann, { xp: 900 });
		await givePet(bob, { xp: 100 });
		await refreshPetBoards(now);
		expect(names((await readPetBoards(now)).level)).toEqual(["ann", "bob"]);

		await ProfileModel.updateOne(
			{ userId: ann.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		const { level, rarest, species } = await readPetBoards(now);
		for (const board of [level, rarest, species]) {
			expect(names(board)).toEqual(["bob"]);
			expect(board[0]?.rank).toBe(1);
		}
	});
});

test("the odds of a pet", () => {
	expect(petOneIn("Common", false)).toBe(2);
	expect(petOneIn("Mythic", false)).toBe(167);
	expect(petOneIn("Mythic", true)).toBe(16_667);
});
