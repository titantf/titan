// Marketplace sales history, buy orders and a listing that sells for items.
// Sales in the past have no API (a sale happens now), so the 30 days of
// history are written through the model; everything else goes through the
// real routes as the acting player.
import type { mongoose } from "@hype/db";
import {
	InventoryItemModel,
	MarketListingModel,
	MarketSaleModel,
	StoreItemModel,
} from "@hype/db";

import { rollupDailyBuckets } from "../../../services/market/sales-rollup";
import type { Seeder, SeedUser } from "../context";
import { rng } from "../context";

const GIFT_OR_EXP_PACK_RE = /gift|exppack/iu;

const DAY_MS = 86_400_000;
const HISTORY_DAYS = 30;
const ITEMS = 12;

interface Def {
	_id: mongoose.Types.ObjectId;
	price?: number;
}

/** A dozen priced items: the ones with listings first, so their pages have a chart. */
async function pickItems(): Promise<Def[]> {
	const listed = await MarketListingModel.distinct("itemId", {
		status: "active",
	});
	const withListings = await StoreItemModel.find(
		{ _id: { $in: listed }, price: { $gt: 0 } },
		{ price: 1 }
	)
		.sort({ _id: 1 })
		.limit(ITEMS)
		.lean<Def[]>();
	if (withListings.length >= ITEMS) {
		return withListings;
	}
	const more = await StoreItemModel.find(
		{
			_id: { $nin: withListings.map((d) => d._id) },
			function: { $not: GIFT_OR_EXP_PACK_RE },
			price: { $gt: 0, $lte: 5000 },
		},
		{ price: 1 }
	)
		.sort({ _id: 1 })
		.limit(ITEMS - withListings.length)
		.lean<Def[]>();
	return [...withListings, ...more];
}

export async function seedMarketExchange(s: Seeder): Promise<void> {
	const r = rng("market-exchange");
	const { players } = s;
	const defs = await pickItems();
	if (defs.length === 0 || players.length < 4) {
		s.log("! market-exchange: no priced items or players to seed");
		return;
	}
	const now = Date.now();

	// 1. Thirty days of sales per item: a price that drifts, busier lately.
	const already = await MarketSaleModel.countDocuments({
		soldAt: { $lt: new Date(now - 2 * DAY_MS) },
	});
	if (already === 0) {
		const rows: Record<string, unknown>[] = [];
		for (const def of defs) {
			const shop = def.price ?? 500;
			const base = shop * (0.55 + r.next() * 0.5);
			const drift = (r.next() - 0.4) * 0.012;
			for (let day = HISTORY_DAYS - 1; day >= 0; day -= 1) {
				const trend = base * (1 + drift * (HISTORY_DAYS - day));
				const sales = r.int(0, day < 7 ? 5 : 3);
				for (let n = 0; n < sales; n += 1) {
					const [buyer, seller] = r.sample(players, 2) as [SeedUser, SeedUser];
					const price = Math.max(
						1,
						Math.min(shop * 2, Math.round(trend * (0.92 + r.next() * 0.16)))
					);
					rows.push({
						buyerId: buyer.id,
						itemId: def._id,
						price,
						sellerId: seller.id,
						soldAt: new Date(
							now - day * DAY_MS - Math.floor(r.next() * (DAY_MS - 60_000))
						),
						source: r.chance(0.25) ? "buy_order" : "listing",
					});
				}
			}
		}
		await MarketSaleModel.insertMany(rows);
		await rollupDailyBuckets(new Date(), {
			since: new Date(now - (HISTORY_DAYS + 1) * DAY_MS),
		});
		s.log(
			`market-exchange: ${rows.length} past sales for ${defs.length} items`
		);
	}

	// 2. Open buy orders below the usual price (the depth list of an item).
	for (const [i, def] of defs.slice(0, 8).entries()) {
		const shop = def.price ?? 500;
		for (let n = 0; n < 3; n += 1) {
			const buyer = players[(i * 3 + n + 5) % players.length];
			if (!buyer) {
				continue;
			}
			const cents = Math.max(1, Math.round(shop * (0.35 + n * 0.08)));
			await s.attempt(buyer, "POST", "/market/orders", {
				allowAboveListing: true,
				itemId: String(def._id),
				price: (cents / 100).toFixed(2),
				quantity: r.int(1, 4),
			});
		}
	}

	// 3. One real sale into a buy order and one listing that sells for items.
	const owned = await InventoryItemModel.find({
		favourite: { $ne: true },
		itemId: { $in: defs.slice(0, 8).map((d) => d._id) },
		loadoutSlot: null,
	})
		.limit(40)
		.lean();
	const seller = (userId: unknown) =>
		players.find((p) => p.id === String(userId));
	const [first, ...rest] = owned.filter((row) => seller(row.userId));
	const firstSeller = first ? seller(first.userId) : undefined;
	if (first && firstSeller) {
		await s.attempt(firstSeller, "POST", "/market/orders/sell", {
			inventoryItemId: String(first._id),
			minPrice: 1,
		});
	}
	const swap = rest.find((row) => String(row.itemId) !== String(first?.itemId));
	const swapSeller = swap ? seller(swap.userId) : undefined;
	const wanted = defs.filter((d) => String(d._id) !== String(swap?.itemId));
	if (swap && swapSeller && wanted.length >= 2) {
		await s.attempt(swapSeller, "POST", "/market/listings", {
			inventoryItemId: String(swap._id),
			wants: [
				{ itemId: String(wanted[0]?._id), quantity: 1 },
				{ itemId: String(wanted[1]?._id), quantity: 2 },
			],
		});
	}
}
