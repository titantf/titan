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
import type {
	StorePurchasePayload,
	StorePurchaseResult,
} from "@hype/game-contract";
import { bulkTotalCents } from "@hype/game-contract";

import { addToCart, getCartCount } from "../../commerce/cart";
import { isShopItem, salePrice } from "../../commerce/items";
import type { PurchaseLine } from "../../commerce/purchase";
import { executePurchase, purchaseFingerprint } from "../../commerce/purchase";
import { getProfileByUserId } from "../../commerce/users";
import type { EventCtx } from "../core/registry";
import type { StoreItemDoc } from "./items";
import { loadItem, ownerOf, toItemRef } from "./items";

/** Item types bought without the "Equip …?" offer (legacy purchase.sp). */
const NOT_EQUIPPABLE_TYPES = new Set(["Miscellaneous", "Passive"]);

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
	if (!isShopItem(item)) {
		ctx.reject("NOT_PURCHASABLE", "This item is not purchasable");
	}
	const unit = salePrice(item.price ?? 0, item.sale);
	if (
		payload.expectedUnitPriceCents !== undefined &&
		payload.expectedUnitPriceCents !== unit
	) {
		ctx.reject("PRICE_CHANGED", "The price of this item changed");
	}
	const total = bulkTotalCents(unit, payload.quantity);
	ctx.budget("creditsSpentCents", total);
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
			currency: "credits",
			kind: "item",
			lines: unitLines(item, total, payload.quantity),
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
	const balance = (await getBalances(owner.userId, ctx.session))?.credits ?? 0;
	ctx.hot(owner.steamId, "wallet.credits", balance);
	ctx.touch(owner.steamId, "inventory");
	ctx.audit({ itemId: String(item._id), totalCents: total });
	return {
		balanceCents: balance,
		equippable: !NOT_EQUIPPABLE_TYPES.has(item.type ?? ""),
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
