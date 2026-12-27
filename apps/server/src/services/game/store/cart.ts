// The website cart as an in-game menu (#1953): `store.cart.set`,
// `store.cart.clear`, `store.cart.checkout` and what
// `GET /players/:steamId64/cart` shows. Prices, limits, vouchers and sale
// rules are the website's (commerce/cart.ts).
//
// The checkout runs inside the event transaction with the GameEvent id as
// idempotency key: a repeated event returns its stored result and never
// charges twice, also when the player left or the map changed in between.
import type { OtherTotal } from "@hype/contracts/shop-currency";
import type { VoucherProblem } from "@hype/contracts/vouchers";
import { ProfileModel } from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";
import {
	CART_OTHER_MAX,
	type GameCart,
	type StoreCartCheckoutPayload,
	type StoreCartCheckoutResult,
	type StoreCartClearResult,
	type StoreCartSetPayload,
	type StoreCartSetResult,
} from "@hype/game-contract";

import {
	clearCart,
	getCart,
	getCartCount,
	payCartInGame,
	setCartQuantity,
} from "../../commerce/cart";
import { cleanItemName } from "../../commerce/items";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { itemRefOf, ownerOf } from "./items";

/** Bought items the plugin announces by name. */
const NAMED_ITEMS = 10;

/** Why the cart's voucher takes nothing off, in one short menu line. */
const VOUCHER_PROBLEM: Record<VoucherProblem, string> = {
	ended: "It has ended",
	expired: "It has expired",
	"no-copy": "You no longer have it",
	"no-match": "Not for these items",
	used: "You already used it",
	"used-up": "It is used up",
};

/** Money as the plugin reads it: whole cents as text, never negative. */
const cents = (value: number) => String(Math.max(0, Math.round(value)));

/** Gems as the plugin reads them: never negative (#233). */
const whole = (value: number) =>
	Math.min(CART_OTHER_MAX, Math.max(0, Math.round(value)));

export async function applyCartSet(
	ctx: EventCtx,
	{ itemRef, quantity }: StoreCartSetPayload
): Promise<StoreCartSetResult> {
	const { userId } = ownerOf(ctx);
	const { name } = await setCartQuantity(userId, itemRef, quantity);
	return {
		cartCount: await getCartCount(userId),
		name,
		quantity,
	};
}

export async function applyCartClear(
	ctx: EventCtx
): Promise<StoreCartClearResult> {
	const { userId } = ownerOf(ctx);
	return { removed: await clearCart(userId) };
}

export async function applyCartCheckout(
	ctx: EventCtx,
	{ expectedOther = [], expectedTotalCents }: StoreCartCheckoutPayload
): Promise<StoreCartCheckoutResult> {
	const { steamId, userId } = ownerOf(ctx);
	const paid = await payCartInGame(userId, {
		afterCommit: ctx.afterCommit,
		expectedOther,
		expectedTotal: Number(expectedTotalCents),
		requestId: `game:${ctx.eventId}`,
		session: ctx.session,
	});
	const { currency, items, otherTotals = [] } = paid;
	// The first amount is in credits when any were paid (#233).
	const total = currency === "credits" ? paid.total : 0;
	const others: OtherTotal[] =
		currency === "credits"
			? otherTotals
			: [{ amount: paid.total, currency }, ...otherTotals];
	// Over the server's budget: the throw rolls the purchase back.
	ctx.budget("storeSpentCents", total);
	for (const { amount } of others) {
		ctx.budget("gemsSpent", amount);
	}
	const balances = await getBalances(userId, ctx.session);
	const balance = balances?.credits ?? 0;
	ctx.hot(steamId, "wallet.credits", balance);
	const other = others.map((one) => ({
		amount: whole(one.amount),
		balance: whole(balances?.[one.currency] ?? 0),
		currency: one.currency,
	}));
	for (const one of other) {
		ctx.hot(steamId, `wallet.${one.currency}`, one.balance);
	}
	ctx.touch(steamId, "inventory");
	ctx.audit({
		totalCents: total,
		...(others.length > 0 ? { otherTotals: others } : {}),
	});

	const bought = new Map<string, StoreCartCheckoutResult["items"][number]>();
	for (const { id, name, quality } of items) {
		const seen = bought.get(id);
		if (seen) {
			seen.n += 1;
		} else {
			bought.set(id, { n: 1, name: cleanItemName(name), quality });
		}
	}
	return {
		balanceCents: cents(balance),
		count: items.length,
		items: [...bought.values()].slice(0, NAMED_ITEMS),
		...(other.length > 0 ? { other } : {}),
		totalCents: cents(total),
	};
}

/**
 * The player's cart, total and balance; null for an unknown player. A plugin
 * that does not know prices in `gems` would show them as credits (#233): it
 * gets only what costs credits, and its checkout of such a cart is refused.
 */
export async function cartForGame(
	steamId: string,
	gems = false
): Promise<GameCart | null> {
	const owner = await ProfileModel.findOne({ steamId }, "userId").lean<{
		userId: ObjectId;
	}>();
	if (!owner) {
		return null;
	}
	const [cart, balances] = await Promise.all([
		getCart(owner.userId),
		getBalances(owner.userId),
	]);
	const balance = balances?.credits ?? 0;
	const { voucher } = cart;
	const lines = gems
		? cart.lines
		: cart.lines.filter(({ item }) => !item.currency);
	const otherTotals = gems ? (cart.otherTotals ?? []) : [];
	const other = otherTotals.map(({ amount, currency }) => {
		const has = balances?.[currency] ?? 0;
		return {
			amount: whole(amount),
			balance: whole(has),
			currency,
			left: whole(has - amount),
			missing: whole(amount - has),
		};
	});
	const shown = (item: (typeof cart.lines)[number]["item"], n: number) => ({
		n,
		name: cleanItemName(item.name),
		quality: item.quality,
		ref: itemRefOf({ _id: item.id, legacyId: item.legacyId }),
	});
	return {
		balanceCents: cents(balance),
		count: lines.reduce((sum, { quantity }) => sum + quantity, 0),
		ended: (cart.ended ?? []).map((row) => shown(row.item, row.quantity)),
		leftCents: cents(balance - cart.total),
		lines: lines.map((line) => ({
			...shown(line.item, line.quantity),
			...(line.item.currency ? { cur: line.item.currency } : {}),
			totalCents: cents(line.lineTotal),
			unitCents: cents(line.unitPrice),
		})),
		missingCents: cents(cart.total - balance),
		...(other.length > 0 ? { other } : {}),
		totalCents: cents(cart.total),
		voucher: voucher
			? {
					discountCents: cents(voucher.discount),
					name: voucher.name,
					problem: voucher.problem ? VOUCHER_PROBLEM[voucher.problem] : "",
				}
			: null,
	};
}
