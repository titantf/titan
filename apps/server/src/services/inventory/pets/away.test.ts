// The My pets page (#4585): pets that are away are still listed with where they
// are, only for their owner, and the heart goes on several at once.
//
// Run: bun test src/services/inventory/pets/away.test.ts
import { beforeEach, expect, test } from "bun:test";
import { InventoryItemModel, StoreItemModel } from "@hype/db";

import { startAuction } from "../../market/auctions";
import { createListing } from "../../market/listings";
import {
	actor,
	makePlayer,
	type Player,
	setupHistoryDb,
} from "../history-test-helpers";
import { awayPets } from "./away";
import { sendPets } from "./expeditions";
import { favouritePets } from "./favourite";
import { openServer, playOn } from "./stadium-testing";
import { placePet } from "./stadiums";
import { givePet } from "./testing";

setupHistoryDb();

const HOUR = 3_600_000;
const AN_ID = /^[0-9a-f]{24}$/;

let player: Player;

beforeEach(async () => {
	player = await makePlayer("keeper");
});

const away = async (who = player) => (await awayPets(who.userId)).pets;

/** A pet that may be sold for up to a few credits. */
async function dearPet(name: string): Promise<string> {
	const { id, itemId } = await givePet(player, { name });
	await StoreItemModel.updateOne({ _id: itemId }, { $set: { price: 1000 } });
	return id;
}

test("a pet in the bag is not away", async () => {
	await givePet(player);
	expect(await away()).toEqual([]);
});

test("a pet on an expedition, until it is back", async () => {
	const { id } = await givePet(player, { name: "Scout" });
	const now = new Date();
	await sendPets(player, { hours: 4, petIds: [id], place: "ctf_2fort" }, now);
	const [pet, ...rest] = await away();
	expect(rest).toEqual([]);
	expect(pet).toMatchObject({
		listingId: null,
		pet: { id, name: "Scout" },
		place: "ctf_2fort",
		priceCents: null,
		until: new Date(now.getTime() + 4 * HOUR).toISOString(),
		where: "trip",
	});
});

test("a pet in a stadium", async () => {
	const { id } = await givePet(player);
	const now = new Date();
	const server = await openServer(["pl_upward"]);
	await playOn(server, "pl_upward", [player], now);
	await placePet(player, "pl_upward", id, now);
	expect(await away()).toMatchObject([
		{ pet: { id }, place: "pl_upward", until: null, where: "stadium" },
	]);
});

test("pets on the Market and in an auction, with the price", async () => {
	const sold = await dearPet("Sold");
	const bid = await dearPet("Bid");
	await createListing(actor(player), sold, 500);
	await startAuction(actor(player), {
		buyout: null,
		durationMs: 24 * HOUR,
		inventoryItemId: bid,
		startPrice: 100,
	});
	const pets = await away();
	expect(pets).toHaveLength(2);
	expect(pets.find(({ where }) => where === "sale")).toMatchObject({
		pet: { name: "Sold" },
		priceCents: 500,
		until: null,
	});
	expect(pets.find(({ where }) => where === "auction")).toMatchObject({
		pet: { id: bid, name: "Bid" },
		priceCents: 100,
	});
	for (const { listingId } of pets) {
		expect(listingId).toMatch(AN_ID);
	}
});

test("never the pets of another player", async () => {
	const { id } = await givePet(player);
	await sendPets(player, { hours: 1, petIds: [id], place: "ctf_2fort" });
	expect(await away(await makePlayer("other"))).toEqual([]);
});

test("the heart goes on every chosen pet, never on another player's", async () => {
	const other = await makePlayer("other");
	const mine = [(await givePet(player)).id, (await givePet(player)).id];
	const theirs = (await givePet(other)).id;
	const hearts = async () =>
		(await InventoryItemModel.find({ favourite: true }, { _id: 1 }).lean())
			.map(({ _id }) => String(_id))
			.toSorted();
	const set = (favourite: boolean) =>
		favouritePets(player, { favourite, ids: [...mine, theirs] });
	expect(await set(true)).toEqual({ favourite: true, updated: 2 });
	expect(await set(true)).toEqual({ favourite: true, updated: 2 });
	expect(await hearts()).toEqual(mine.toSorted());
	await set(false);
	expect(await hearts()).toEqual([]);
});
