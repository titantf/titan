// An account whose deletion runs opens nothing new on the Marketplace (#5171).
// Auctions and bids: auctions.test.ts.
import { describe, expect, test } from "bun:test";
import {
	AccountDeletionModel,
	MarketBuyOrderModel,
	MarketListingModel,
	MysteryboxModel,
} from "@hype/db";

import { placeBuyOrder } from "./buy-orders";
import {
	copiesOf,
	creditsOf,
	giveItem,
	makeItem,
	makeUser,
	setupMarketDb,
} from "./exchange-test-helpers";
import { createListing } from "./listings";
import { createMysterybox } from "./mysteryboxes";

setupMarketDb();

const DAY_MS = 86_400_000;

describe("an account that is being deleted", () => {
	test("lists, orders and bundles nothing, until the run is put off", async () => {
		const ann = await makeUser("ann", 1000);
		const [sold, wanted, boxed] = [
			await makeItem(1000),
			await makeItem(1000),
			await makeItem(1000),
		];
		const listed = await giveItem(ann, sold._id);
		const inBox = await giveItem(ann, boxed._id);
		const request = await AccountDeletionModel.create({
			keepUntil: new Date(Date.now() + 30 * DAY_MS),
			runAfter: new Date(),
			status: "running",
			userId: ann.userId,
		});
		const opens = [
			() => createListing(ann, listed._id, 500),
			() =>
				placeBuyOrder(ann, {
					itemId: wanted._id,
					priceCents: 300,
					quantity: 2,
				}),
			() =>
				createMysterybox(ann, {
					itemIds: [String(inBox._id)],
					message: "",
					name: "Hats",
					priceCents: 500,
				}),
		];
		const open = () =>
			Promise.all([
				MarketListingModel.countDocuments({ status: "active" }),
				MarketBuyOrderModel.countDocuments({ status: "open" }),
				MysteryboxModel.countDocuments({}),
			]);
		for (const start of opens) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await expect(start()).rejects.toMatchObject({
				code: "DELETION_STARTED",
				status: 409,
			});
		}
		expect(await open()).toEqual([0, 0, 0]);
		expect(await creditsOf(ann)).toBe(1000);
		expect(await copiesOf(ann, sold._id)).toBe(1);
		expect(await copiesOf(ann, boxed._id)).toBe(1);

		await AccountDeletionModel.updateOne(
			{ _id: request._id },
			{ $set: { status: "pending" } }
		);
		for (const start of opens) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await start();
		}
		expect(await open()).toEqual([1, 1, 1]);
		expect(await creditsOf(ann)).toBe(400);
	});
});
