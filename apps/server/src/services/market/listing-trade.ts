// "Trade for it": a buyer takes a listing that sells for items. One
// transaction: the listing flips `active` → `sold` (the same conditional
// update as a credit buy), the wanted copies leave the buyer for the seller,
// any credits on top move, and the listed item goes to the buyer.
import type { TradeForListingResult } from "@hype/contracts/market-exchange";
import { MarketListingModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { debit } from "@hype/db/lib/wallet";

import { emailListingSold } from "../email/triggers";
import { moveFromMarket, pruneLoadout } from "../inventory";
import {
	type Actor,
	copyLabel,
	dollars,
	type Id,
	itemLabel,
	MarketError,
	notify,
	toObjectId,
} from "./common";
import { assertWantsTradable, moveToSeller, resolveGiven } from "./item-trades";
import { type ListingLean, listedItem } from "./listing-views";
import { afterWrite, ownRecentPurchase } from "./listings";
import { assertWearAsSeen } from "./sale-wear";
import { paySeller, recordSale } from "./settlement";
import { assertItemMarketable } from "./tradable";
import { assertTransferAllowed } from "./transfer-guard";

export async function tradeForListing(
	actor: Actor,
	listingId: Id,
	give?: string[],
	seenWear?: number
): Promise<TradeForListingResult> {
	const result = await afterWrite(
		withTransaction(async (session) => {
			const now = new Date();
			// Only one buyer wins this flip; everything below commits with it.
			const listing = await MarketListingModel.findOneAndUpdate(
				{ _id: toObjectId(listingId), forItems: true, status: "active" },
				{ $set: { buyerId: actor.userId, closedAt: now, status: "sold" } },
				{ returnDocument: "before", session }
			).lean<ListingLean>();
			if (!listing) {
				const own = await ownRecentPurchase(listingId, actor, session);
				if (own) {
					// A retry of the caller's own trade: the result, nothing moves again.
					const replay = {
						copyId: own.copyId,
						credits: own.price,
						gave: 0,
						item: own.item,
						label: own.label,
					};
					return { sale: null, view: replay };
				}
				throw new MarketError(
					409,
					"SOLD",
					"This listing is gone: someone else took it, or the seller removed it."
				);
			}
			if (String(listing.sellerId) === String(actor.userId)) {
				throw new MarketError(
					409,
					"OWN_LISTING",
					"You cannot trade for your own listing. Remove it instead."
				);
			}
			const wants = listing.wants ?? [];
			if (wants.length === 0) {
				throw new MarketError(
					409,
					"NOT_FOR_ITEMS",
					"This listing does not ask for items."
				);
			}
			assertWearAsSeen(listing, seenWear);
			await assertTransferAllowed({
				actor,
				creditsFrom: listing.price > 0 ? [actor] : [],
				givers: [{ steamId: listing.sellerSteamId, userId: listing.sellerId }],
				kind: "market",
				now,
				session,
			});
			// Checked again at the moment of the swap, not only when it was
			// listed: the listed item and every wanted item must be tradable.
			await assertItemMarketable(listing.itemId, session);
			await assertWantsTradable(
				wants.map((w) => w.itemId),
				session
			);
			// The buyer's copies: owned by them right now (a copy they listed
			// has left their inventory, so it cannot be given), or the trade is
			// refused.
			const given = await resolveGiven(actor, wants, give, session);
			await moveToSeller(
				given,
				actor.userId,
				{ steamId: listing.sellerSteamId, userId: listing.sellerId },
				listing._id,
				session
			);
			// Given items leave the buyer: unequip the last copies.
			await pruneLoadout(actor.userId, {
				itemIds: wants.map((w) => w.itemId),
				session,
			});
			let fee = 0;
			if (listing.price > 0) {
				// Credits on top: debit before credit, as in a credit buy.
				const ref = { id: listing._id, type: "MarketListing" };
				await debit(actor.userId, "credits", listing.price, {
					meta: { to: String(listing.sellerId) },
					reason: "market.listing.trade",
					ref,
					session,
				});
				({ fee } = await paySeller(listing.sellerId, listing.price, {
					meta: { from: String(actor.userId) },
					reason: "market.listing.trade",
					ref,
					session,
				}));
			}
			const copyId = await moveFromMarket(listing, actor, "sold", session);
			// Recorded with no credit price: it counts in no median or chart.
			await recordSale(
				{
					buyerId: actor.userId,
					extraCredits: listing.price,
					fee,
					itemId: listing.itemId,
					listingId: listing._id,
					price: 0,
					sellerId: listing.sellerId,
					soldAt: now,
					source: "item_trade",
				},
				session
			);
			const item = await listedItem(listing, actor.userId, session);
			const label = itemLabel(item);
			await notify(
				[
					{
						category: "market",
						message: `${actor.name} traded for your ${copyLabel(item)} on the Market. ${given.length === 1 ? "The item" : `The ${given.length} items`} you asked for ${given.length === 1 ? "is" : "are"} in your inventory${listing.price > 0 ? `, and your account has been credited ${dollars(listing.price - fee)}` : ""}.`,
						payload: {
							href: "/inventory",
							listingId: String(listing._id),
						},
						recipientId: listing.sellerId,
						senderId: actor.userId,
						title: "Item Traded on the Market",
						type: "market.listing.sold",
					},
				],
				session
			);
			const sale = {
				feeCents: fee,
				item,
				itemLabel: label,
				itemsReceived: given.length,
				listingId: listing._id,
				netCents: listing.price - fee,
				priceCents: listing.price,
				sellerId: listing.sellerId,
				soldAt: now,
			};
			const view = {
				copyId: String(copyId),
				credits: listing.price,
				gave: given.length,
				item,
				label,
			};
			return { sale, view };
		})
	);
	// Committed, and taken by this request (not a retry of an earlier trade).
	if (result.sale) {
		emailListingSold(result.sale);
	}
	return result.view;
}
