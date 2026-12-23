// Shopping cart (cart.php, load_user_cart.php, add/increment/decrement/
// remove_cart.php, checkout_cart.php). One CartItem document per unit.
import { CartItemModel, mongoose, StoreItemModel } from "@hype/db";
import { MAX_CART_UNITS } from "./constants";
import { assertShownPrice, CommerceError } from "./errors";
import {
	getStoreItem,
	isShopItem,
	itemDisplayName,
	type StoreItemLean,
	salePrice,
	serializeItem,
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
import { sortBy } from "./sort";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId, getRecipient } from "./users";

const toObjectId = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

export interface CartLine {
	item: ReturnType<typeof serializeItem>;
	lineTotal: number;
	quantity: number;
	unitPrice: number;
}

/** load_user_cart.php + update_cart.php: grouped cart, totals and count. */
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
		if (!(item && isShopItem(item))) {
			continue; // free / removed / no longer sold items are skipped (legacy JOIN … price > 0)
		}
		const unitPrice = salePrice(item.price ?? 0, item.sale);
		lines.push({
			item: serializeItem(item),
			lineTotal: unitPrice * row.quantity,
			quantity: row.quantity,
			unitPrice,
		});
	}
	return {
		count: lines.reduce((n, l) => n + l.quantity, 0),
		lines,
		total: lines.reduce((n, l) => n + l.lineTotal, 0),
	};
}

export function getCartCount(userId: Id): Promise<number> {
	return CartItemModel.countDocuments({ userId });
}

const notPurchasable = () =>
	new CommerceError(400, "NOT_PURCHASABLE", "This item is not purchasable");

/** add_cart.php / increment_cart.php / update_cart_item.php: +1 unit. */
export async function addToCart(userId: Id, itemRef: string) {
	const profile = await getProfileByUserId(userId);
	const item = await getStoreItem(itemRef);
	if (!isShopItem(item)) {
		throw notPurchasable();
	}
	const count = await CartItemModel.countDocuments({ userId });
	if (count >= MAX_CART_UNITS) {
		throw new CommerceError(
			409,
			"CART_FULL",
			`Your cart can hold at most ${MAX_CART_UNITS} items`
		);
	}
	await CartItemModel.create({
		itemId: item._id,
		steamId: profile.steamId,
		userId,
	});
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
		throw new CommerceError(404, "NOT_IN_CART", "Item is not in your cart");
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
		throw new CommerceError(404, "NOT_IN_CART", "Item is not in your cart");
	}
	return { name: itemDisplayName(item) };
}

/** Cart rows that can still be bought, with their sale prices. */
async function loadCartLines(
	userId: Id,
	session: ClientSession | null
): Promise<{ cartIds: ObjectId[]; lines: PurchaseLine[] }> {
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
	for (const row of rows) {
		const item = byId.get(String(row.itemId));
		if (item && isShopItem(item)) {
			lines.push({ item, price: salePrice(item.price ?? 0, item.sale) });
			cartIds.push(row._id);
		}
	}
	return { cartIds, lines };
}

const cartEmpty = () =>
	new CommerceError(400, "CART_EMPTY", "Your shopping cart is empty");

/**
 * checkout_cart.php: pay the whole cart with credits, for self or as a gift.
 * `offFeed` keeps a gift off the drops feed (#1061). Refused (409
 * PRICE_CHANGED) when the cart costs more than `expectedTotal`.
 */
export function checkoutCart(
	userId: Id,
	requestId: string,
	recipientId?: string | null,
	offFeed = false,
	expectedTotal?: number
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
		const spec: PurchaseSpec = {
			currency: "credits",
			kind: "cart",
			lines: [],
			offFeed: Boolean(gift && offFeed),
			giftNotice: (total) => ({
				message: `${buyer.name ?? "Someone"} has gifted you their shopping cart worth $${(total / 100).toFixed(2)}!`,
				payload: { from: String(buyer.userId) },
				title: "New Gift",
				type: "shop.gift.cart",
			}),
			prepare: async (session) => {
				const { cartIds, lines } = await loadCartLines(userId, session);
				if (!lines.length) {
					throw cartEmpty();
				}
				assertShownPrice(
					lines.reduce((sum, line) => sum + line.price, 0),
					expectedTotal
				);
				spec.lines = lines;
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
			reason: gift ? "shop.cart.gift" : "shop.cart",
			recipient: gift ? recipient : null,
		};
		return executePurchase(buyer, req, spec);
	});
}
