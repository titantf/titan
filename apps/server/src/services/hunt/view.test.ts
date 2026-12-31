// What /api/hunt says about the players (#2407): who holds each card, where it
// is, and who is ahead by the same rule as the win.
//
// Run: bun test src/services/hunt/view.test.ts
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { HOUR_MS } from "@hype/contracts/auction-rules";
import { HUNT_CARD_COUNT, huntAnswerSchema } from "@hype/contracts/hunt";
import {
	HuntCardModel,
	InventoryItemModel,
	MarketAuctionModel,
	ProfileModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { startAuction } from "../market/auctions";
import { createListing } from "../market/listings";
import { claimHunt } from "./claim";
import {
	findCard,
	HUNT_TEST_MODELS,
	handOver,
	makePlayer,
	type Player,
	runHunt,
} from "./hunt.fixtures";
import { publicHunt } from "./view";

setDefaultTimeout(30_000);

let sam: Player;
let kim: Player;

/** The hunt as it goes out, checked against the contract. */
async function shown() {
	const { hunt } = huntAnswerSchema.parse(await publicHunt());
	if (!hunt) {
		throw new Error("no hunt");
	}
	return hunt;
}

/** "Name: 1, 2" of each player in the standings. */
const ahead = async (): Promise<string[]> =>
	(await shown()).standings.map(
		({ cards, player }) => `${player.name}: ${cards.join(", ")}`
	);

const copyOf = async (serial: number): Promise<string> =>
	String((await InventoryItemModel.findOne({ serial }).lean())?._id);

beforeAll(async () => {
	await setupGameTests(HUNT_TEST_MODELS);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sam = await makePlayer("76561198358700301");
	kim = await makePlayer("76561198358700302");
});

test("nobody holds a card before the first find", async () => {
	await runHunt();
	const hunt = await shown();
	expect(hunt.cards.every(({ holder }) => holder === null)).toBe(true);
	expect(hunt.standings).toEqual([]);
});

test("the look of a player goes along", async () => {
	await runHunt();
	await ProfileModel.updateOne(
		{ userId: sam.userId },
		{ $set: { avatar: "https://avatars.steamstatic.com/sam.jpg" } }
	);
	await findCard(sam, 1);
	const [card] = (await shown()).cards;
	expect(card?.foundBy).toMatchObject({
		avatar: "https://avatars.steamstatic.com/sam.jpg",
		name: sam.name,
		steamId: sam.steamId,
	});
	expect(card?.holder?.player).toEqual(card?.foundBy ?? undefined);
});

test("holder and standings follow a trade; the finder stays", async () => {
	await runHunt();
	const first = await findCard(sam, 1);
	await findCard(sam, 2);
	await findCard(kim, 3);
	expect(await ahead()).toEqual([`${sam.name}: 1, 2`, `${kim.name}: 3`]);
	await handOver(first, kim);
	expect(await ahead()).toEqual([`${kim.name}: 1, 3`, `${sam.name}: 2`]);
	const [card] = (await shown()).cards;
	expect(card?.foundBy?.steamId).toBe(sam.steamId);
	expect(card?.holder).toMatchObject({
		auctionId: null,
		place: "inventory",
		player: { steamId: kim.steamId },
	});
});

test("wrapped, listed and at auction: it says so, and it does not count", async () => {
	await runHunt();
	const wrapped = await findCard(sam, 1);
	const listed = await findCard(sam, 2);
	const offered = await findCard(sam, 3);
	await findCard(sam, 4);
	await InventoryItemModel.collection.updateOne(
		{ serial: wrapped },
		{ $set: { wrap: { at: new Date() } } }
	);
	await createListing(sam, await copyOf(listed), 500);
	const auction = await startAuction(sam, {
		buyout: null,
		durationMs: 24 * HOUR_MS,
		inventoryItemId: await copyOf(offered),
		startPrice: 100,
	});
	const hunt = await shown();
	expect(hunt.cards.slice(0, 4).map(({ holder }) => holder?.place)).toEqual([
		"wrapped",
		"listing",
		"auction",
		"inventory",
	]);
	expect(hunt.cards[2]?.holder?.auctionId).toBe(String(auction._id));
	expect(
		hunt.cards.slice(0, 4).map(({ holder }) => holder?.player.steamId)
	).toEqual(Array.from({ length: 4 }, () => sam.steamId));
	expect(await ahead()).toEqual([`${sam.name}: 4`]);
});

test("a card in a test auction shows no auction (#535)", async () => {
	await runHunt();
	const offered = await findCard(sam, 1);
	const auction = await startAuction(sam, {
		buyout: null,
		durationMs: 24 * HOUR_MS,
		inventoryItemId: await copyOf(offered),
		startPrice: 100,
	});
	await MarketAuctionModel.updateOne(
		{ _id: auction._id },
		{ $set: { test: true } }
	);
	const [card] = (await shown()).cards;
	expect(card?.holder).toMatchObject({ auctionId: null, place: "elsewhere" });
	expect(JSON.stringify(await publicHunt())).not.toContain(String(auction._id));
});

test("a card that is out says nothing about its server", async () => {
	await runHunt();
	await HuntCardModel.updateOne(
		{ card: 1 },
		{
			$set: {
				placement: {
					area: "In the middle of the map.",
					confirmedAt: new Date(),
					id: "place-1",
					map: "pl_upward",
					placedAt: new Date(),
					serverId: "665f00000000000000000001",
				},
			},
		}
	);
	const text = JSON.stringify(await publicHunt());
	expect(text).toContain("Payload");
	for (const secret of [
		"upward",
		"665f00000000000000000001",
		"In the middle",
	]) {
		expect(text).not.toContain(secret);
	}
});

test("after the end there are holders and a winner, and no standings", async () => {
	const { number } = await runHunt();
	for (let card = 1; card <= HUNT_CARD_COUNT; card += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one find after the other, as in play
		await findCard(sam, card);
	}
	await claimHunt(sam, number);
	const hunt = await shown();
	expect(hunt.standings).toEqual([]);
	expect(hunt.winner).toMatchObject({ name: sam.name, steamId: sam.steamId });
	expect(hunt.cards.every(({ holder }) => holder !== null)).toBe(true);
});
