// Escrow conservation: replay a random sequence of place, fill, cancel,
// expiry and listing buys, and after every step the credits of all players
// plus what every open buy order holds is the same number, and so is the
// number of copies of every item.
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	LedgerEntryModel,
	MarketBuyOrderModel,
	MarketListingModel,
	ProfileModel,
} from "@hype/db";

import { sellToBuyOrder } from "./buy-order-fill";
import {
	BUY_ORDER_TTL_MS,
	cancelBuyOrder,
	expireBuyOrders,
	placeBuyOrder,
} from "./buy-orders";
import type { Actor } from "./common";
import {
	copiesEverywhere,
	creditsEverywhere,
	giveItem,
	makeItem,
	makeUser,
	setupMarketDb,
} from "./exchange-test-helpers";
import { buyListing, createListing } from "./listings";

setupMarketDb();

/**
 * Deterministic PRNG (Park and Miller's minimal standard generator): a failing
 * sequence can be replayed. Every product stays under 2^53, so it is exact.
 */
const PM_MODULUS = 2_147_483_647;
const PM_MULTIPLIER = 16_807;
function rng(seed: number) {
	let a = (Math.abs(Math.trunc(seed)) % (PM_MODULUS - 1)) + 1;
	return () => {
		a = (a * PM_MULTIPLIER) % PM_MODULUS;
		return (a - 1) / (PM_MODULUS - 1);
	};
}

const PLAYERS = 6;
const ITEMS = 3;
const STEPS = 140;
const START_CREDITS = 20_000;
const COPIES_EACH = 4;

describe("credits and items are conserved", () => {
	for (const seed of [1, 20_261_201]) {
		test(`random sequence, seed ${seed}`, async () => {
			const random = rng(seed);
			const int = (max: number) => Math.floor(random() * max);
			const players: Actor[] = [];
			for (let n = 0; n < PLAYERS; n += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: setup in order
				players.push(await makeUser(`player-${n}`, START_CREDITS));
			}
			const items = await Promise.all(
				Array.from({ length: ITEMS }, () => makeItem(1000))
			);
			for (const player of players) {
				for (const item of items) {
					for (let c = 0; c < COPIES_EACH; c += 1) {
						// biome-ignore lint/performance/noAwaitInLoops: setup in order
						await giveItem(player, item._id);
					}
				}
			}
			const total = PLAYERS * START_CREDITS;
			const copies = PLAYERS * COPIES_EACH;
			let clock = Date.now();
			const outcomes: Record<string, number> = {};
			const count = (name: string) => {
				outcomes[name] = (outcomes[name] ?? 0) + 1;
			};

			const step = async () => {
				const who = players[int(PLAYERS)] as Actor;
				const item = items[int(ITEMS)] as (typeof items)[number];
				const action = int(6);
				if (action === 0 || action === 1) {
					await placeBuyOrder(who, {
						allowAboveListing: true,
						itemId: item._id,
						priceCents: 50 + int(1900),
						quantity: 1 + int(5),
					});
					return "place";
				}
				if (action === 2) {
					const copy = await InventoryItemModel.findOne({
						itemId: item._id,
						userId: who.userId,
					}).lean();
					if (!copy) {
						return "nothing to sell";
					}
					await sellToBuyOrder(who, copy._id, 1);
					return "fill";
				}
				if (action === 3) {
					const order = await MarketBuyOrderModel.findOne({
						userId: who.userId,
					})
						.sort({ _id: -1 })
						.lean();
					if (!order) {
						return "nothing to cancel";
					}
					await cancelBuyOrder(who, order._id);
					return "cancel";
				}
				if (action === 4) {
					// Time passes: some orders are past their 30 days.
					clock += Math.floor(BUY_ORDER_TTL_MS / 3);
					const { expired } = await expireBuyOrders(new Date(clock));
					return expired > 0 ? "expiry" : "sweep";
				}
				// A plain listing and its purchase run through the same payout.
				const copy = await InventoryItemModel.findOne({
					itemId: item._id,
					userId: who.userId,
				}).lean();
				const listed = await MarketListingModel.findOne({
					itemId: item._id,
					sellerId: { $ne: who.userId },
					status: "active",
				}).lean();
				if (listed) {
					await buyListing(who, listed._id);
					return "buy";
				}
				if (copy) {
					await createListing(who, copy._id, 100 + int(1800));
					return "list";
				}
				return "idle";
			};

			for (let n = 0; n < STEPS; n += 1) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: one step after another
					count(await step());
				} catch (error) {
					// A refused step (no funds, no order, a limit) moves nothing.
					count(`refused ${(error as { code?: string }).code ?? "error"}`);
				}
				expect(await creditsEverywhere()).toBe(total);
			}
			for (const item of items) {
				// biome-ignore lint/performance/noAwaitInLoops: three items
				expect(await copiesEverywhere(item._id)).toBe(copies);
			}
			// The sequence really exercised every path.
			for (const name of ["place", "fill", "cancel", "expiry"]) {
				expect(outcomes[name] ?? 0).toBeGreaterThan(0);
			}
			// The ledger agrees with the balances: every delta sums to the change.
			const profiles = await ProfileModel.find({}, { credits: 1 }).lean();
			const ledger = await LedgerEntryModel.aggregate<{ sum: number }>([
				{ $match: { currency: "credits" } },
				{ $group: { _id: null, sum: { $sum: "$delta" } } },
			]);
			expect(
				profiles.reduce((sum, p) => sum + (p.credits ?? 0), 0) - total
			).toBe(ledger[0]?.sum ?? 0);
			// No balance ever went below zero.
			expect(profiles.every((p) => (p.credits ?? 0) >= 0)).toBe(true);
		}, 120_000);
	}
});
