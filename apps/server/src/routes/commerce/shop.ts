// Shop, bundles, cart, gift shop, EXP packs, cheat codes and promo codes. Every spend route is
// idempotent on the Idempotency-Key header (also the purchase request id).
import {
	buyItemRequestSchema,
	cartChangeResultSchema,
	cartCheckoutRequestSchema,
	cartQuantitySchema,
	giftRequestSchema,
	itemRefSchema,
	ownedItemsSchema,
	type PricedBuyRequest,
	pricedBuyRequestSchema,
	purchaseResultSchema,
	shopBuyRequestSchema,
} from "@hype/contracts/commerce";
import { CONSUMABLE_KIND_TYPES } from "@hype/contracts/consumable-kinds";
import { dailySalesSchema } from "@hype/contracts/daily-sales";
import {
	bundleSlugSchema,
	buyBundleRequestSchema,
	myShopBundleSchema,
	shopBundleSchema,
	shopBundlesSchema,
} from "@hype/contracts/shop-bundles";
import { shopFrontSchema } from "@hype/contracts/shop-front";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { needsSteamSignIn } from "../../lib/in-game/session";
import { describe, type RouteError } from "../../lib/route-meta";
import {
	bundlesOfItem,
	buyBundle,
	getBundle,
	listBundles,
	myBundle,
} from "../../services/commerce/bundles";
import {
	addToCart,
	checkoutCart,
	decrementCart,
	getCart,
	getCartCount,
	removeFromCart,
	setCartQuantity,
} from "../../services/commerce/cart";
import {
	getItemDetail,
	listCatalog,
	listGiftShop,
	SHOP_KINDS,
} from "../../services/commerce/catalog";
import { SHOP_CATEGORIES } from "../../services/commerce/constants";
import { redeemCoupon, redeemHistory } from "../../services/commerce/coupons";
import { getDailySales } from "../../services/commerce/daily-sales";
import { dealsCache } from "../../services/commerce/daily-sales-pick";
import {
	rankRecipients,
	suggestRecipients,
} from "../../services/commerce/recipient-suggestions";
import {
	buyCheatCode,
	buyExpPack,
	buyGiftCard,
	buyItem,
	buyPlusGift,
} from "../../services/commerce/shop";
import { getShopFront } from "../../services/commerce/shop-front";
import { searchRecipients } from "../../services/commerce/users";
import { myOwnedItems } from "../../services/inventory/owned-items";
import { cartLimit, purchaseLimit, requestKey } from "./common";
import { VOUCHER_REFUSED } from "./vouchers";

const bundleParam = z.object({ slug: bundleSlugSchema });
const itemParam = z.object({ id: itemRefSchema });
/** Titan+ only, dated and limited items (#1811): refused, nothing charged. */
const SALE_RULES: RouteError[] = [
	{ code: "PLUS_REQUIRED", status: 403 },
	{ code: "SALE_ENDED", status: 409 },
	{ code: "SALE_NOT_STARTED", status: 409 },
	{ code: "SOLD_OUT", status: 409 },
];
const purchased = (summary: string, errors: RouteError[] = []) =>
	describe({
		errors: [...errors, ...SALE_RULES],
		response: purchaseResultSchema,
		summary,
		tags: ["commerce"],
	});
/** The price went up since the buyer saw it; nothing was charged. */
const PRICE_CHANGED: RouteError[] = [{ code: "PRICE_CHANGED", status: 409 }];

/** Never made, switched off, or an item in it is no longer sold. */
const BUNDLE_GONE: RouteError[] = [{ code: "BUNDLE_NOT_FOUND", status: 404 }];

/** An EXP pack or a cheat code, never for more gems than the buyer saw. */
const buyForGems = (
	c: Context<AppEnv>,
	buy: typeof buyExpPack,
	{ amount, expectedPrice, itemId }: PricedBuyRequest
) => buy(currentUser(c).id, itemId, requestKey(c), amount, expectedPrice);

export const shopRoutes = new Hono<AppEnv>()
	/** GET /shop/items?category&kind&search&order=1..10&page&limit (load_shop_items.php). */
	.get(
		"/shop/items",
		validate(
			"query",
			z.object({
				// The old names of tools and Paint Cans still work (#1829).
				category: z
					.enum([...SHOP_CATEGORIES, ...CONSUMABLE_KIND_TYPES])
					.default("Any"),
				kind: z.enum(SHOP_KINDS).optional(),
				limit: z.coerce.number().int().min(1).max(100).default(60),
				order: z.coerce.number().int().min(1).max(10).default(1),
				page: z.coerce.number().int().min(1).max(10_000).default(1),
				search: z.string().max(100).default(""),
			})
		),
		async (c) => {
			cacheFor(c, 30);
			return c.json(await listCatalog(c.req.valid("query")));
		}
	)
	/** GET /shop/items/:id (load_shop_item.php). */
	.get("/shop/items/:id", validate("param", itemParam), async (c) => {
		cacheFor(c, 30);
		const item = await getItemDetail(c.req.valid("param").id);
		return c.json({ ...item, bundles: await bundlesOfItem(item.id) });
	})
	/** GET /shop/bundles: items sold together for less (#314, #1850). */
	.get(
		"/shop/bundles",
		describe({
			response: shopBundlesSchema,
			summary: "Every bundle on sale, with its items",
			tags: ["commerce"],
		}),
		async (c) => {
			cacheFor(c, 30);
			return c.json({ bundles: await listBundles() });
		}
	)
	/** GET /shop/bundles/:slug. */
	.get(
		"/shop/bundles/:slug",
		describe({
			errors: BUNDLE_GONE,
			response: shopBundleSchema,
			summary: "One bundle with its items",
			tags: ["commerce"],
		}),
		validate("param", bundleParam),
		async (c) => {
			cacheFor(c, 30);
			return c.json(await getBundle(c.req.valid("param").slug));
		}
	)
	/** GET /shop/bundles/:slug/mine: my price, without the looks I have. */
	.get(
		"/shop/bundles/:slug/mine",
		describe({
			errors: BUNDLE_GONE,
			response: myShopBundleSchema,
			summary: "What a bundle costs me, and which of its items I own",
			tags: ["commerce"],
		}),
		requireUser,
		validate("param", bundleParam),
		async (c) =>
			c.json(
				await myBundle(
					{ steamId: currentProfile(c).steamId, userId: currentUser(c).id },
					c.req.valid("param").slug
				)
			)
	)
	/** POST /shop/bundles/:slug/buy { expectedPrice? }. */
	.post(
		"/shop/bundles/:slug/buy",
		purchased("Buy a bundle with credits, without the looks I own", [
			...BUNDLE_GONE,
			...PRICE_CHANGED,
			{ code: "BUNDLE_OWNED", status: 409 },
		]),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("param", bundleParam),
		validate("json", buyBundleRequestSchema),
		async (c) =>
			c.json(
				await buyBundle(
					currentUser(c).id,
					c.req.valid("param").slug,
					requestKey(c),
					c.req.valid("json").expectedPrice
				)
			)
	)
	/** GET /shop/front: today's deals, new and popular items. */
	.get(
		"/shop/front",
		describe({
			response: shopFrontSchema,
			summary: "The shop front page: today's deals, new and popular items",
			tags: ["commerce"],
		}),
		async (c) => {
			const front = await getShopFront();
			const { fresh, stale } = dealsCache(new Date(front.now));
			cacheFor(c, fresh, { staleWhileRevalidate: stale });
			return c.json(front);
		}
	)
	/** GET /owned: my own counts for "You own 3". It takes no player. */
	.get(
		"/owned",
		describe({
			response: ownedItemsSchema,
			summary: "How many of each item I own",
			tags: ["commerce"],
		}),
		requireUser,
		async (c) => c.json(await myOwnedItems(currentUser(c).id))
	)
	/** GET /shop/daily-sales: today's deals, with the time they end. */
	.get(
		"/shop/daily-sales",
		describe({
			response: dailySalesSchema,
			summary: "Today's shop deals and when they end",
			tags: ["commerce"],
		}),
		async (c) => {
			const deals = await getDailySales();
			// Never kept past the end of the day the answer is about.
			const left = (Date.parse(deals.endsAt) - Date.parse(deals.now)) / 1000;
			cacheFor(c, Math.min(30, left), { staleWhileRevalidate: 0 });
			return c.json(deals);
		}
	)
	.post(
		"/shop/buy",
		purchased("Buy copies of one item, in its currency", PRICE_CHANGED),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", shopBuyRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			const { id, role } = currentUser(c);
			return c.json(
				await buyItem(
					id,
					b.itemId,
					requestKey(c),
					b.expectedPrice,
					b.amount,
					role,
					b.currency
				)
			);
		}
	)
	/* ------------------------------- cart ------------------------------- */
	/** GET /cart → { lines, total, count } (load_user_cart.php + update_cart.php). */
	.get("/cart", requireUser, async (c) =>
		c.json(await getCart(currentUser(c).id))
	)
	/** GET /cart/count (shop.php cart badge). */
	.get("/cart/count", requireUser, async (c) =>
		c.json({ count: await getCartCount(currentUser(c).id) })
	)
	/** POST /cart/items { amount?, itemId } → +amount (add_cart / increment_cart / update_cart_item). */
	.post(
		"/cart/items",
		describe({ status: 201 }),
		requireUser,
		cartLimit,
		idempotent(),
		validate("json", buyItemRequestSchema),
		async (c) => {
			const user = currentUser(c);
			const { amount, itemId } = c.req.valid("json");
			const added = await addToCart(user.id, itemId, amount);
			return c.json({ ...added, cart: await getCart(user.id) }, 201);
		}
	)
	/** POST /cart/items/:id/decrement → −1 (decrement_cart.php). */
	.post(
		"/cart/items/:id/decrement",
		requireUser,
		cartLimit,
		idempotent(),
		validate("param", itemParam),
		async (c) => {
			const user = currentUser(c);
			const res = await decrementCart(user.id, c.req.valid("param").id);
			return c.json({ ...res, cart: await getCart(user.id) });
		}
	)
	/** PUT /cart/items/:id { quantity } → exactly that many (#1823). */
	.put(
		"/cart/items/:id",
		describe({
			errors: [
				{ code: "NOT_IN_CART", status: 404 },
				{ code: "CART_FULL", status: 409 },
				{ code: "SALE_ENDED", status: 409 },
				{ code: "SALE_NOT_STARTED", status: 409 },
			],
			response: cartChangeResultSchema,
			summary: "Set how many of an item my cart holds",
			tags: ["commerce"],
		}),
		requireUser,
		cartLimit,
		idempotent(),
		validate("param", itemParam),
		validate("json", cartQuantitySchema),
		async (c) => {
			const user = currentUser(c);
			const { quantity } = c.req.valid("json");
			const res = await setCartQuantity(
				user.id,
				c.req.valid("param").id,
				quantity
			);
			return c.json({ ...res, cart: await getCart(user.id) });
		}
	)
	/** DELETE /cart/items/:id → remove all units (remove_cart.php). */
	.delete(
		"/cart/items/:id",
		requireUser,
		cartLimit,
		idempotent(),
		validate("param", itemParam),
		async (c) => {
			const user = currentUser(c);
			const res = await removeFromCart(user.id, c.req.valid("param").id);
			return c.json({ ...res, cart: await getCart(user.id) });
		}
	)
	/** POST /cart/checkout: `cartCheckoutRequestSchema` (checkout_cart.php). */
	.post(
		"/cart/checkout",
		purchased("Pay the whole cart, in each item's currency, or gift it", [
			...PRICE_CHANGED,
			...VOUCHER_REFUSED,
		]),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", cartCheckoutRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			// A gift needs the normal Steam sign-in; your own cart does not (#1561).
			needsSteamSignIn(c, Boolean(b.recipientId));
			return c.json(
				await checkoutCart(
					currentUser(c).id,
					requestKey(c),
					b.recipientId,
					b.offFeed,
					b.expectedTotal,
					b.expectedOther
				)
			);
		}
	)
	/* ---------------------------- gift shop ----------------------------- */
	/** GET /gifts → { plus, giftcards, exppacks, cheatcodes } (gifts.php, gems.php EXP Packs and Cheat Codes tabs). */
	.get("/gifts", async (c) => {
		cacheFor(c, 60);
		return c.json(await listGiftShop());
	})
	/** POST /gifts/giftcard { itemId, recipientId } (buy_giftcard.php). */
	.post(
		"/gifts/giftcard",
		purchased("Send a credits gift card", PRICE_CHANGED),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", giftRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			return c.json(
				await buyGiftCard(
					currentUser(c).id,
					b.itemId,
					b.recipientId,
					requestKey(c),
					b.offFeed,
					b.expectedPrice
				)
			);
		}
	)
	/** POST /gifts/plus { itemId, recipientId } (buy_plus.php). */
	.post(
		"/gifts/plus",
		purchased("Send a Titan+ pass paid in gems", PRICE_CHANGED),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", giftRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			return c.json(
				await buyPlusGift(
					currentUser(c).id,
					b.itemId,
					b.recipientId,
					requestKey(c),
					b.offFeed,
					b.expectedPrice
				)
			);
		}
	)
	/** POST /exppacks/buy { amount?, itemId } (buy_exppack.php). */
	.post(
		"/exppacks/buy",
		purchased("Buy EXP packs with gems", PRICE_CHANGED),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", pricedBuyRequestSchema),
		async (c) => c.json(await buyForGems(c, buyExpPack, c.req.valid("json")))
	)
	/** POST /cheatcodes/buy { amount?, itemId } (gems, like EXP packs; used in game only). */
	.post(
		"/cheatcodes/buy",
		purchased("Buy cheat codes with gems", PRICE_CHANGED),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", pricedBuyRequestSchema),
		async (c) => c.json(await buyForGems(c, buyCheatCode, c.req.valid("json")))
	)
	/**
	 * GET /recipients?q= (gift recipient search, 3+ characters). With no q:
	 * the sender's recent contacts and online players to pick from (#839);
	 * with one, contacts and online players first among the matches (#1056).
	 */
	.get(
		"/recipients",
		requireUser,
		rateLimit({
			key: "commerce.recipients",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", z.object({ q: z.string().max(64).default("") })),
		async (c) => {
			const { q } = c.req.valid("query");
			const userId = currentUser(c).id;
			const items = q.trim()
				? await rankRecipients(userId, q, await searchRecipients(q))
				: await suggestRecipients(userId);
			return c.json({ items });
		}
	)
	/* ---------------------------- promotions ---------------------------- */
	/** POST /promotions/redeem { code } (promotions.php). */
	.post(
		"/promotions/redeem",
		requireUser,
		rateLimit({ key: "commerce.redeem", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("json", z.object({ code: z.string().trim().min(1).max(64) })),
		async (c) =>
			c.json(await redeemCoupon(currentUser(c).id, c.req.valid("json").code))
	)
	/** GET /promotions/history (Redeem History). */
	.get("/promotions/history", requireUser, async (c) =>
		c.json({ items: await redeemHistory(currentUser(c).id) })
	);
