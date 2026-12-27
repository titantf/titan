// `store.purchase` and `store.cart.add` (legacy titan/item/shop/{inspect,
// purchase,cart}.sp, rows 62, 64, 65).
//
// The purchase goes through the website's purchase path (commerce
// `executePurchase`): $gte-guarded debit with the `ShopPurchase` ledger ref,
// one inventory row per unit with its `paidPrice` (caps the 60% buy-back),
// the `sold` counter and the `ShopPurchase` log (requestId `game:<eventId>`,
// so the website's order history lists game purchases). It runs inside the
// event transaction; the GameEvent id is the idempotency key (a replayed
// event returns its stored result), so `purchaseOnce` (E11000 replay
// detection, which cannot run inside a transaction) is not used.
import type { mongoose } from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";
import {
	bulkTotalCents,
	type StorePurchasePayload,
	type StorePurchaseResult,
} from "@hype/game-contract";

import { addToCart, getCartCount } from "../../commerce/cart";
import { isSoldInShop, shopPriceOf } from "../../commerce/items";
import {
	executePurchase,
	type PurchaseLine,
	purchaseFingerprint,
} from "../../commerce/purchase";
import { getProfileByUserId } from "../../commerce/users";
import { slotsForItem } from "../../inventory/loadout-slots";
import type { EventCtx } from "../core/registry";
import { loadItem, ownerOf, type StoreItemDoc, toItemRef } from "./items";

/**
 * One line per unit whose prices sum to exactly `total` (the bulk discount is
 * spread over the units; the first `total % quantity` units carry the extra cent).
 */
export function unitLines(
	item: StoreItemDoc,
	total: number,
	quantity: number
): PurchaseLine[] {
	const base = Math.floor(total / quantity);
	const extra = total - base * quantity;
	return Array.from({ length: quantity }, (_, i) => ({
		item,
		price: i < extra ? base + 1 : base,
	}));
}

export async function applyPurchase(
	ctx: EventCtx,
	payload: StorePurchasePayload
): Promise<StorePurchaseResult> {
	const owner = ownerOf(ctx);
	const item = await loadItem(ctx, payload.itemRef);
	if (!isSoldInShop(item)) {
		ctx.reject("NOT_PURCHASABLE", "This item is not purchasable");
	}
	const { currency, price: unit } = shopPriceOf(item);
	const inCredits = currency === "credits";
	const shown = payload.expectedUnitPriceCents;
	if (
		(payload.currency ?? "credits") !== currency ||
		(shown === undefined ? !inCredits : shown !== unit)
	) {
		ctx.reject("PRICE_CHANGED", "The price of this item changed");
	}
	// The bulk discount is about credits (#233).
	const total = inCredits
		? bulkTotalCents(unit, payload.quantity)
		: unit * payload.quantity;
	ctx.budget(inCredits ? "storeSpentCents" : "gemsSpent", total);
	const buyer = await getProfileByUserId(owner.userId, ctx.session);
	let inventoryIds: mongoose.Types.ObjectId[] = [];
	await executePurchase(
		buyer,
		{
			fingerprint: purchaseFingerprint({
				items: Array.from({ length: payload.quantity }, () => String(item._id)),
				kind: "item",
			}),
			requestId: `game:${ctx.eventId}`,
		},
		{
			currency,
			kind: "item",
			lines: unitLines(item, total, payload.quantity).map((line) => ({
				...line,
				currency,
			})),
			onDone: (_session, _total, ids) => {
				inventoryIds = ids;
				return Promise.resolve();
			},
			reason: "game:store.purchase",
			recipient: null,
			afterCommit: ctx.afterCommit,
			session: ctx.session,
		}
	);
	const balances = await getBalances(owner.userId, ctx.session);
	const balance = balances?.[currency] ?? 0;
	ctx.hot(owner.steamId, `wallet.${currency}`, balance);
	ctx.touch(owner.steamId, "inventory");
	ctx.audit({
		itemId: String(item._id),
		...(inCredits ? { totalCents: total } : { currency, total }),
	});
	return {
		balanceCents: balance,
		...(currency === "credits" ? {} : { currency }),
		equippable: slotsForItem(item).length > 0,
		inventoryIds: inventoryIds.map(String),
		item: toItemRef(item),
		quantity: payload.quantity,
		totalCents: total,
		unitPriceCents: unit,
	};
}

/** Website cart +1 (commerce `addToCart`: NOT_PURCHASABLE, CART_FULL). */
export async function applyCartAdd(
	ctx: EventCtx,
	payload: { itemRef: string }
): Promise<{ cartCount: number; name: string }> {
	const owner = ownerOf(ctx);
	const { name } = await addToCart(owner.userId, payload.itemRef);
	const cartCount = await getCartCount(owner.userId);
	return { cartCount, name };
}
