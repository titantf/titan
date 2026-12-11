// Item history: the serial survives a whole life, a copy older than the log
// is adopted on its first move, and after a random walk of movements the
// last entry of every copy agrees with where the copy really is.
import { describe, expect, test } from "bun:test";
import {
	BankItemModel,
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { buyListing, createListing, removeListing } from "../market/listings";
import { acceptOffer } from "../market/trades";
import type { Player } from "./history-test-helpers";
import {
	actor,
	entriesOf,
	giveCopy as give,
	lastAgrees,
	makePlayer,
	makeStoreItem,
	rowIdOf,
	setupHistoryDb,
	sendTrade as trade,
	whereIs,
} from "./history-test-helpers";
import type { HoldRef } from "./holds";
import { holdItems, releaseHeldItems } from "./holds";
import { deleteItem } from "./items";

setupHistoryDb();

/** Stake one inventory row in a coinflip of its own; returns the hold. */
async function stake(player: Player, rowId: string): Promise<HoldRef> {
	const ref = { refId: new mongoose.Types.ObjectId(), refType: "Coinflip" };
	await withTransaction((session) =>
		holdItems(player.userId, [rowId], ref, session)
	);
	return ref;
}

describe("a whole life", () => {
	test("create, list, sell, trade, stake, list, sell: one serial, seq 0..n, no gaps", async () => {
		const [ann, bob, cat, dan] = await Promise.all(
			["ann", "bob", "cat", "dan"].map((name) =>
				makePlayer(name, { credits: 10_000 })
			)
		);
		if (!(ann && bob && cat && dan)) {
			throw new Error("players missing");
		}
		const hat = await makeStoreItem({ price: 1000 });
		const copy = await give(ann, hat._id);
		const first = await createListing(actor(ann), copy.id, 300);
		await buyListing(actor(bob), first.id);
		await acceptOffer(
			actor(cat),
			await trade(bob, cat, [await rowIdOf(copy.serial)])
		);
		await releaseHeldItems(await stake(cat, await rowIdOf(copy.serial)));
		const second = await createListing(
			actor(cat),
			await rowIdOf(copy.serial),
			450
		);
		await buyListing(actor(dan), second.id);
		const entries = await entriesOf(copy.serial);
		expect(entries.map((e) => e.event)).toEqual([
			"created",
			"listed",
			"sold",
			"traded",
			"locked",
			"unlocked",
			"listed",
			"sold",
		]);
		expect(entries.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
		expect(await whereIs(copy.serial)).toEqual({
			holderId: String(dan.userId),
			location: "inventory",
		});
		// One copy, one serial, in exactly one place.
		expect(
			await InventoryItemModel.countDocuments({ serial: copy.serial })
		).toBe(1);
		expect(
			await ItemHistoryModel.countDocuments({
				event: "created",
				itemId: hat._id,
			})
		).toBe(1);
	});

	test("a copy older than the log is adopted on its first move", async () => {
		const seller = await makePlayer("seller");
		const hat = await makeStoreItem({ price: 1000 });
		const old = await InventoryItemModel.create({
			itemId: hat._id,
			steamId: seller.steamId,
			userId: seller.userId,
		});
		const listing = await createListing(actor(seller), String(old._id), 500);
		const stored = await MarketListingModel.findById(listing.id).lean();
		const serial = (stored?.snapshot as { serial?: number } | undefined)
			?.serial;
		expect(typeof serial).toBe("number");
		const entries = await entriesOf(serial ?? 0);
		expect(entries.map((e) => e.event)).toEqual(["created", "listed"]);
		expect(entries[0]).toMatchObject({
			location: "inventory",
			origin: "unknown",
			recorded: false,
		});
	});
});

describe("conservation", () => {
	test("after a random sequence of movements every copy's last entry agrees with where it is", async () => {
		const players = await Promise.all(
			["p1", "p2", "p3"].map((name) => makePlayer(name, { credits: 100_000 }))
		);
		const hat = await makeStoreItem({ price: 1000 });
		const serials: number[] = [];
		for (const player of players) {
			for (let i = 0; i < 2; i += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
				serials.push((await give(player, hat._id)).serial);
			}
		}
		// A fixed pseudo-random walk (reproducible): each step tries one move.
		let seed = 20_261_201;
		const next = (n: number) => {
			seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
			return seed % n;
		};
		const steps: (() => Promise<unknown>)[] = [];
		for (let i = 0; i < 40; i += 1) {
			const serial = serials[next(serials.length)] as number;
			const other = players[next(players.length)] as Player;
			const move = next(5);
			steps.push(async () => {
				const place = await whereIs(serial);
				const holder = players.find((p) => String(p.userId) === place.holderId);
				if (!holder) {
					return;
				}
				if (place.location === "inventory" && move === 0) {
					await createListing(actor(holder), await rowIdOf(serial), 200);
				} else if (place.location === "inventory" && move === 1) {
					await stake(holder, await rowIdOf(serial));
				} else if (place.location === "inventory" && move === 2) {
					if (String(other.userId) !== place.holderId) {
						await acceptOffer(
							actor(other),
							await trade(holder, other, [await rowIdOf(serial)])
						);
					}
				} else if (place.location === "market") {
					const listing = await MarketListingModel.findOne({
						"snapshot.serial": serial,
						status: "active",
					}).lean();
					if (listing && String(other.userId) !== place.holderId) {
						await buyListing(actor(other), String(listing._id));
					} else if (listing) {
						await removeListing(actor(holder), String(listing._id));
					}
				} else if (place.location === "bank") {
					const held = await BankItemModel.findOne({
						deleted: false,
						serial,
					}).lean();
					const ref = held?.lockRef;
					if (ref?.refId && ref.refType) {
						await releaseHeldItems({
							refId: ref.refId,
							refType: ref.refType,
						});
					}
				} else if (move === 4) {
					await deleteItem(holder, await rowIdOf(serial));
				}
			});
		}
		for (const step of steps) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			await step();
		}
		for (const serial of serials) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			expect(await lastAgrees(serial)).toBe(true);
			const entries = await entriesOf(serial);
			expect(entries.map((e) => e.seq)).toEqual(entries.map((_, i) => i));
		}
		// Nothing was created or lost by the moves themselves.
		const alive = (
			await Promise.all(serials.map((serial) => whereIs(serial)))
		).filter((place) => place.location !== "gone").length;
		const destroyed = await ItemHistoryModel.countDocuments({
			event: "destroyed",
		});
		expect(alive + destroyed).toBe(serials.length);
		expect(await ItemHistoryModel.countDocuments({ event: "created" })).toBe(
			serials.length
		);
	});
});
