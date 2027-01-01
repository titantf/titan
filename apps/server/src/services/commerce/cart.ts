// Shopping cart (cart.php, load_user_cart.php, add/increment/decrement/
// remove_cart.php, checkout_cart.php). One CartItem document per unit.
import {
	type OtherTotal,
	shopAmountsText,
} from "@hype/contracts/shop-currency";
import {
	CartItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { isCreditLine, priceMixedCart, type ShownCart } from "./cart-currency";
import { unitsInCart } from "./cart-units";
import { MAX_CART_UNITS } from "./constants";
import { assertShownPrice, CommerceError } from "./errors";
import {
	getStoreItem,
	isSoldInShop,
	itemDisplayName,
	type StoreItemLean,
	serializeItem,
	shopPriceOf,
	soldInShopFilter,
} from "./items";
import {
	executePurchase,
	type Id,
	type PurchaseLine,
	type PurchaseResult,
	type PurchaseSpec,
	purchaseFingerprint,
	purchaseOnce,
} from "./purchase";
import { otherTotalsOf } from "./purchase-amounts";
import {
	assertOnSale,
	endedInCart,
	inShopFilter,
	isInShopNow,
} from "./sale-window";
import { sortBy } from "./sort";
import type { ClientSession, ObjectId } from "./types";
import {
	type CommerceProfile,
	getProfileByUserId,
	getRecipient,
} from "./users";
import { spendVoucher, type TakenVoucher } from "./voucher-checkout";
import { cartVoucher } from "./vouchers";

const toObjectId = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/** Its prices are in `item.currency`, or in credits without one (#233). */
export interface CartLine {
	item: ReturnType<typeof serializeItem>;
	lineTotal: number;
	quantity: number;
	unitPrice: number;
}

/**
 * load_user_cart.php + update_cart.php: grouped cart, totals and count. The
 * total is in credits and has the discount of the cart's voucher (#202) taken
 * off. What costs gems is in `otherTotals`, at its full price.
 */
export async function getCart(userId: Id) {
	const rows = await CartItemModel.aggregate<{
		_id: ObjectId;
		first: ObjectId;
		quantity: number;
	}>([
		{ $match: { userId: toObjectId(userId) } },
		{
			$group: {
				_id: "$itemId",
				first: { $min: "$_id" },
				quantity: { $sum: 1 },
			},
		},
		{ $sort: { first: 1 } },
	]);
	const items = await StoreItemModel.find({
		_id: { $in: rows.map((r) => r._id) },
	}).lean<StoreItemLean[]>();
	const byId = new Map(items.map((i) => [String(i._id), i]));
	const lines: CartLine[] = [];
	for (const row of rows) {
		const item = byId.get(String(row._id));
		if (!(item && isInShopNow(item))) {
			continue; // free / removed / no longer sold items are skipped (legacy JOIN … price > 0)
		}
		const { price: unitPrice } = shopPriceOf(item);
		lines.push({
			item: serializeItem(item),
			lineTotal: unitPrice * row.quantity,
			quantity: row.quantity,
			unitPrice,
		});
	}
	const inCredits = lines.filter(({ item }) => isCreditLine(item));
	const others = otherTotalsOf(
		lines.map(({ item, lineTotal }) => ({
			currency: item.currency,
			price: lineTotal,
		}))
	);
	const voucher = await cartVoucher(
		userId,
		inCredits.map((l) => ({
			itemId: l.item.id,
			price: l.unitPrice,
			quantity: l.quantity,
		}))
	);
	return {
		...endedInCart(rows, items),
		count: lines.reduce((n, l) => n + l.quantity, 0),
		lines,
		...(others.length > 0 ? { otherTotals: others } : {}),
		total:
			inCredits.reduce((n, l) => n + l.lineTotal, 0) - (voucher?.discount ?? 0),
		...(voucher ? { voucher } : {}),
	};
}

/** The same number as `count` of the cart. */
export const getCartCount = (userId: Id): Promise<number> =>
	unitsInCart(userId, inShopFilter());

const notPurchasable = () =>
	new CommerceError(400, "NOT_PURCHASABLE", "This item is not purchasable");

const cartFull = () =>
	new CommerceError(
		409,
		"CART_FULL",
		`Your cart can hold at most ${MAX_CART_UNITS} items`
	);

const notInCart = () =>
	new CommerceError(404, "NOT_IN_CART", "Item is not in your cart");

/** Adds to one cart wait for each other: more tries than the default 5. */
const CART_TX = { maxRetries: 20 };

/**
 * Refuses `more` units that do not fit. Two adds at once only insert, and
 * neither counts what the other inserts: both write the profile first, so one
 * of them runs again and counts the full cart.
 */
async function assertRoomFor(more: number, userId: Id, session: ClientSession) {
	await ProfileModel.updateOne(
		{ userId },
		{ $currentDate: { updatedAt: true } },
		{ session, timestamps: false }
	);
	const count = await unitsInCart(userId, soldInShopFilter, session);
	if (count + more > MAX_CART_UNITS) {
		throw cartFull();
	}
}

/** add_cart.php / increment_cart.php / update_cart_item.php: +`amount` units, all or none. */
export async function addToCart(userId: Id, itemRef: string, amount = 1) {
	const profile = await getProfileByUserId(userId);
	const item = await getStoreItem(itemRef);
	if (!isSoldInShop(item)) {
		throw notPurchasable();
	}
	assertOnSale([item]);
	const { steamId } = profile;
	await withTransaction(async (session) => {
		await assertRoomFor(amount, userId, session);
		await CartItemModel.insertMany(
			Array.from({ length: amount }, () => ({
				itemId: item._id,
				steamId,
				userId,
			})),
			{ session }
		);
	}, CART_TX);
	return { name: itemDisplayName(item) };
}

/**
 * The cart holds exactly `quantity` of an item that is in it (#1823): one
 * write for any number of presses of "+" and "-". 0 takes the item out. An
 * item that left the cart (it was just bought) is not put back.
 */
export async function setCartQuantity(
	userId: Id,
	itemRef: string,
	quantity: number
) {
	const item = await getStoreItem(itemRef);
	const mine = { itemId: item._id, userId };
	await withTransaction(async (session) => {
		const rows = await CartItemModel.find(mine, "_id steamId", { session })
			.sort({ _id: 1 })
			.lean<{ _id: ObjectId; steamId?: string }[]>();
		const [oldest] = rows;
		if (!oldest) {
			throw notInCart();
		}
		const more = quantity - rows.length;
		if (more > 0) {
			if (!isSoldInShop(item)) {
				throw notPurchasable();
			}
			assertOnSale([item]);
			await assertRoomFor(more, userId, session);
			// A checkout at once: both write this row, so one of them runs again
			// on what the other left.
			await CartItemModel.updateOne(
				{ _id: oldest._id },
				{ addedAt: new Date() },
				{ session }
			);
			await CartItemModel.insertMany(
				Array.from({ length: more }, () => ({
					...mine,
					steamId: oldest.steamId,
				})),
				{ session }
			);
		} else if (more < 0) {
			await CartItemModel.deleteMany(
				{ _id: { $in: rows.slice(more).map((row) => row._id) } },
				{ session }
			);
		}
	}, CART_TX);
	return { name: itemDisplayName(item) };
}

/** decrement_cart.php: −1 unit (oldest row). */
export async function decrementCart(userId: Id, itemRef: string) {
	const item = await getStoreItem(itemRef);
	const removed = await CartItemModel.findOneAndDelete(
		{ itemId: item._id, userId },
		{ sort: { _id: 1 } }
	);
	if (!removed) {
		throw notInCart();
	}
	const quantity = await CartItemModel.countDocuments({
		itemId: item._id,
		userId,
	});
	return { name: itemDisplayName(item), quantity };
}

/** remove_cart.php: remove every unit of an item. */
export async function removeFromCart(userId: Id, itemRef: string) {
	const item = await getStoreItem(itemRef);
	const { deletedCount } = await CartItemModel.deleteMany({
		itemId: item._id,
		userId,
	});
	if (!deletedCount) {
		throw notInCart();
	}
	return { name: itemDisplayName(item) };
}

/** Take everything out, ended sales too. Returns the number of units removed. */
export async function clearCart(userId: Id): Promise<number> {
	const { deletedCount } = await CartItemModel.deleteMany({ userId });
	return deletedCount;
}

/** Cart rows that can still be bought, with their prices, and what else is in it. */
async function loadCartLines(
	userId: Id,
	session: ClientSession | null
): Promise<{ cartIds: ObjectId[]; gone: string[]; lines: PurchaseLine[] }> {
	const rows = await CartItemModel.find({ userId }, "_id itemId", { session })
		.sort(sortBy(["itemId", 1], ["_id", 1]))
		.lean<{ _id: ObjectId; itemId: ObjectId }[]>();
	const items = await StoreItemModel.find(
		{ _id: { $in: rows.map((r) => r.itemId) } },
		null,
		{ session }
	).lean<StoreItemLean[]>();
	const byId = new Map(items.map((i) => [String(i._id), i]));
	const lines: PurchaseLine[] = [];
	const cartIds: ObjectId[] = [];
	const gone = new Set<string>();
	for (const row of rows) {
		const item = byId.get(String(row.itemId));
		if (item && isSoldInShop(item)) {
			lines.push({ item, ...shopPriceOf(item) });
			cartIds.push(row._id);
		} else {
			gone.add(item ? itemDisplayName(item) : "An item");
		}
	}
	return { cartIds, gone: [...gone], lines };
}

/**
 * An item that left the shop is no longer in the cart a player sees, so it can
 * stay behind (#5272). But when the player was shown more than is left, they
 * still saw it: nothing is bought, and they are told.
 */
function assertNoneGone(
	[first, ...more]: readonly string[],
	lines: readonly PurchaseLine[],
	{ expectedOther = [], expectedTotal }: ShownCart
): void {
	if (first === undefined || expectedTotal === undefined) {
		return;
	}
	const credits = lines
		.filter(isCreditLine)
		.reduce((sum, line) => sum + line.price, 0);
	const others = new Map(
		otherTotalsOf(lines).map(({ amount, currency }) => [currency, amount])
	);
	const sawMore =
		credits < expectedTotal ||
		expectedOther.some(
			({ amount, currency }) => (others.get(currency) ?? 0) < amount
		);
	if (sawMore) {
		const names = more.length > 0 ? `${first} and ${more.length} more` : first;
		throw new CommerceError(
			409,
			"CART_CHANGED",
			`${names} left the shop. Nothing was charged.`
		);
	}
}

const cartEmpty = () =>
	new CommerceError(400, "CART_EMPTY", "Your shopping cart is empty");

/** What the player saw; a higher total is refused (409 PRICE_CHANGED). */
interface CartSpecOptions extends ShownCart {
	offFeed?: boolean;
	/** Someone else gets the items; null = the buyer keeps them. */
	recipient?: CommerceProfile | null;
	/** The transaction the caller already runs in (a game event). */
	run?: Pick<PurchaseSpec, "afterCommit" | "session">;
}

/** Pay everything in the buyer's cart, as it is inside the transaction. */
function cartSpec(
	buyer: CommerceProfile,
	{ expectedOther, expectedTotal, offFeed, recipient, run }: CartSpecOptions
): PurchaseSpec {
	const { userId } = buyer;
	let taken: TakenVoucher | null = null;
	const spec: PurchaseSpec = {
		currency: "credits",
		kind: "cart",
		lines: [],
		offFeed: Boolean(recipient && offFeed),
		giftNotice: (_total, paid) => ({
			message: `${buyer.name ?? "Someone"} has gifted you their shopping cart worth ${shopAmountsText(paid)}!`,
			payload: { from: String(userId) },
			title: "New Gift",
			type: "shop.gift.cart",
		}),
		onDone: async (session, _total, _inventoryIds, purchaseId) => {
			if (taken) {
				await spendVoucher(buyer, taken, purchaseId, session);
			}
		},
		prepare: async (session) => {
			const { gone, ...cart } = await loadCartLines(userId, session);
			const priced = await priceMixedCart(
				userId,
				cart,
				{ expectedOther, expectedTotal },
				session
			);
			const { cartIds, lines } = priced;
			if (!lines.length) {
				throw cartEmpty();
			}
			assertShownPrice(
				lines.filter(isCreditLine).reduce((sum, line) => sum + line.price, 0),
				expectedTotal
			);
			assertNoneGone(gone, lines, { expectedOther, expectedTotal });
			spec.lines = lines;
			({ taken } = priced);
			const { deletedCount } = await CartItemModel.deleteMany(
				{ _id: { $in: cartIds }, userId },
				{ session }
			);
			if (deletedCount !== cartIds.length) {
				throw new CommerceError(
					409,
					"CART_CHANGED",
					"Your cart changed, try again"
				);
			}
		},
		reason: recipient ? "shop.cart.gift" : "shop.cart",
		recipient: recipient ?? null,
		...run,
	};
	return spec;
}

/**
 * checkout_cart.php: pay the whole cart, for self or as a gift: each item in
 * its own currency (#233), all of them or none. `offFeed` keeps a gift off the
 * drops feed (#1061). Refused (409 PRICE_CHANGED) when the cart costs more than
 * `expectedTotal`, or more gems than `expectedOther`. The cart's voucher (#202)
 * is taken off and used up by the same transaction.
 */
export function checkoutCart(
	userId: Id,
	requestId: string,
	recipientId?: string | null,
	offFeed = false,
	expectedTotal?: number,
	expectedOther?: readonly OtherTotal[]
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({ kind: "cart", recipientId }),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const recipient = recipientId ? await getRecipient(recipientId) : null;
		const gift = recipient && String(recipient.userId) !== String(buyer.userId);

		// Fail fast on an empty cart; the authoritative read happens again
		// inside the transaction (prepare).
		if (!(await loadCartLines(userId, null)).lines.length) {
			throw cartEmpty();
		}
		return executePurchase(
			buyer,
			req,
			cartSpec(buyer, {
				expectedOther,
				expectedTotal,
				offFeed,
				recipient: gift ? recipient : null,
			})
		);
	});
}

/**
 * The same checkout inside a game event's transaction (#1953). The event id
 * is the idempotency key, so `purchaseOnce` has nothing to add.
 */
export async function payCartInGame(
	userId: Id,
	{
		expectedOther,
		expectedTotal,
		requestId,
		...run
	}: Required<ShownCart> & { requestId: string } & Required<
			Pick<PurchaseSpec, "afterCommit" | "session">
		>
): Promise<PurchaseResult> {
	const buyer = await getProfileByUserId(userId, run.session);
	const fingerprint = purchaseFingerprint({ kind: "cart", recipientId: null });
	return executePurchase(
		buyer,
		{ fingerprint, requestId },
		cartSpec(buyer, { expectedOther, expectedTotal, run })
	);
}
