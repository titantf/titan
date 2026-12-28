// Inventory events of the items domain (legacy titan/item/inventory/{delete,
// favourite,sell}.sp): delete, favourite and sell-back.
//
// Delete and favourite call the inventory package services directly
// (`deleteItem`, `setFavourite`, `setFavouriteForItem`). Sell uses the
// package's pricing rules (`sellPrice` capped by the row's
// `paidPrice`) and its atomic conditional delete + unequip
// (`consumeAndRelease`), but the payout is granted through the reward kernel
// (ledger `ref: GameEvent`, hot `wallet.credits`, server budget), not through
// `sellItem`'s own `credit` call.
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";
import { itemsDelete, itemsFavourite, itemsSell } from "@hype/game-contract";

import {
	consumeAndRelease,
	deleteItem,
	sellPrice,
	setFavourite,
	setFavouriteForItem,
} from "../../inventory";
import {
	ITEM_WRAPPED,
	isWrapped,
	wrappedMessage,
} from "../../inventory/wrapped";
import { registerEvent } from "../core/registry";
import { EMPTY_ITEM_FIELDS, itemFields, ownerOf } from "./common";
import { fillRandomSlots } from "./rolls";

export function registerInventoryEvents(): void {
	registerEvent(itemsDelete, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const row = await InventoryItemModel.findOne(
			{ _id: p.inventoryId, userId: owner.userId },
			{ itemId: 1 },
			{ session }
		).lean();
		const item = row
			? await StoreItemModel.findById(row.itemId, null, { session }).lean()
			: null;
		// deleteItem re-checks ownership, keepsakes and favourites atomically.
		await deleteItem(owner, p.inventoryId);
		ctx.budget("itemsDestroyed", 1);
		ctx.touch(owner.steamId, "inventory", "loadout");
		return {
			inventoryId: p.inventoryId,
			...(item ? itemFields(item) : EMPTY_ITEM_FIELDS),
		};
	});

	registerEvent(itemsFavourite, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		let updated = 1;
		if (p.allCopies) {
			const row = await InventoryItemModel.findOne(
				{ _id: p.inventoryId, userId: owner.userId },
				{ itemId: 1, shiny: 1, unusual: 1, wrap: 1 },
				{ session }
			).lean();
			if (!row) {
				return ctx.reject("ITEM_NOT_FOUND");
			}
			if (row.wrap && String(row.wrap.by) !== String(owner.userId)) {
				// A present from somebody else stands alone: what is inside stays
				// unknown (#4270).
				await setFavourite(owner, p.inventoryId, p.favourite);
			} else {
				// The copies of the backpack row: Unusual and Shiny ones and presents
				// have their own.
				({ updated } = await setFavouriteForItem(
					owner,
					row.itemId,
					p.favourite,
					row.unusual ?? null,
					Boolean(row.shiny),
					Boolean(row.wrap)
				));
			}
		} else {
			await setFavourite(owner, p.inventoryId, p.favourite);
		}
		// Random slots without a usable roll (empty pool, unfavourited roll) fill now.
		await fillRandomSlots(ctx, owner, ctx.profile, ctx.server);
		ctx.touch(owner.steamId, "inventory", "loadout");
		return { favourite: p.favourite, inventoryId: p.inventoryId, updated };
	});

	registerEvent(itemsSell, async (ctx, p, session) => {
		const owner = ownerOf(ctx);
		const row = await InventoryItemModel.findOne(
			{ _id: p.inventoryId, userId: owner.userId },
			null,
			{ session }
		).lean();
		const item = row
			? await StoreItemModel.findById(row.itemId, null, { session }).lean()
			: null;
		if (!(row && item)) {
			return ctx.reject(
				"ITEM_NOT_FOUND",
				"You do not own this item or it no longer exists."
			);
		}
		if (row.favourite) {
			return ctx.reject(
				"FAVOURITE",
				"Favourited items cannot be sold. Unfavourite it first."
			);
		}
		if (isWrapped(row)) {
			return ctx.reject(ITEM_WRAPPED, wrappedMessage("sold"));
		}
		// A copy that was free (a voucher can pay all of it, #202) returns nothing.
		const payout = sellPrice(item, row.paidPrice);
		if (payout <= 0) {
			return ctx.reject(
				"NOT_SELLABLE",
				"This item cannot be sold back to the shop."
			);
		}
		if (
			p.expectedPayoutCents !== undefined &&
			p.expectedPayoutCents !== payout
		) {
			return ctx.reject("PRICE_CHANGED", "The sell price changed.");
		}
		// Conditional delete (+ unequip of the last copy): the loser of a race
		// (or a favourite set meanwhile) gets ITEM_GONE.
		await consumeAndRelease(
			owner,
			row._id,
			item._id,
			session,
			{
				event: "destroyed",
				ref: { id: ctx.gameEventId, type: "GameEvent" },
				via: "shop-sell",
			},
			{ favourite: false }
		);
		ctx.budget("itemsDestroyed", 1);
		await ctx.rewards.grant(
			owner.userId,
			[{ cents: payout, kind: "credits" }],
			{
				reason: "items.sell",
			}
		);
		const balances = await getBalances(owner.userId, session);
		ctx.audit({ itemId: String(item._id), payoutCents: payout });
		ctx.touch(owner.steamId, "inventory", "loadout");
		return {
			balanceCents: balances?.credits ?? 0,
			inventoryId: p.inventoryId,
			payoutCents: payout,
			...itemFields(item),
		};
	});
}
