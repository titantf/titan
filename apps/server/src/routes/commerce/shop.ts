// Shop, cart, gift shop, EXP packs, cheat codes and promo codes. Every spend route is
// idempotent on the Idempotency-Key header (also the purchase request id).
import {
	buyItemRequestSchema,
	cartCheckoutRequestSchema,
	giftRequestSchema,
	itemRefSchema,
	ownedItemsSchema,
	purchaseResultSchema,
	shopBuyRequestSchema,
} from "@hype/contracts/commerce";
import { dailySalesSchema } from "@hype/contracts/daily-sales";
import { shopFrontSchema } from "@hype/contracts/shop-front";
import { SITE_ITEM_KINDS } from "@hype/contracts/site-items";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { needsSteamSignIn } from "../../lib/in-game/session";
import { describe, type RouteError } from "../../lib/route-meta";
import {
	addToCart,
	checkoutCart,
	decrementCart,
	getCart,
	getCartCount,
	removeFromCart,
} from "../../services/commerce/cart";
import {
	getItemDetail,
	listCatalog,
	listGiftShop,
} from "../../services/commerce/catalog";
import { SHOP_CATEGORIES } from "../../services/commerce/constants";
import { redeemCoupon, redeemHistory } from "../../services/commerce/coupons";
import { getDailySales } from "../../services/commerce/daily-sales";
import { dayBounds, dayKey } from "../../services/commerce/daily-sales-pick";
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
import { purchaseLimit, requestKey } from "./common";

const cartLimit = rateLimit({
	key: "commerce.cart",
	max: 60,
	windowMs: 60_000,
});
const itemParam = z.object({ id: itemRefSchema });
const purchased = (summary: string, errors?: RouteError[]) =>
	describe({
		errors,
		response: purchaseResultSchema,
		summary,
		tags: ["commerce"],
	});
/** The price went up since the buyer saw it; nothing was charged. */
const PRICE_CHANGED: RouteError[] = [{ code: "PRICE_CHANGED", status: 409 }];

export const shopRoutes = new Hono<AppEnv>()
	/** GET /shop/items?category&kind&search&order=1..8&page&limit (load_shop_items.php). */
	.get(
		"/shop/items",
		validate(
			"query",
			z.object({
				category: z.enum(SHOP_CATEGORIES).default("Any"),
				kind: z.enum(SITE_ITEM_KINDS).optional(),
				limit: z.coerce.number().int().min(1).max(100).default(60),
				order: z.coerce.number().int().min(1).max(8).default(1),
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
		return c.json(await getItemDetail(c.req.valid("param").id));
	})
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
			const now = new Date(front.now);
			// Never kept past the end of the day the deals are of.
			const { endsAt } = dayBounds(dayKey(now));
			const left = (endsAt.getTime() - now.getTime()) / 1000;
			cacheFor(c, Math.min(30, left), { staleWhileRevalidate: 0 });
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
	/** POST /shop/buy { expectedPrice?, itemId } (buy_item.php). */
	.post(
		"/shop/buy",
		purchased("Buy one shop item with credits", PRICE_CHANGED),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", shopBuyRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			return c.json(
				await buyItem(
					currentUser(c).id,
					b.itemId,
					requestKey(c),
					b.expectedPrice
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
	/** POST /cart/items { itemId } → +1 (add_cart / increment_cart / update_cart_item). */
	.post(
		"/cart/items",
		describe({ status: 201 }),
		requireUser,
		cartLimit,
		idempotent(),
		validate("json", buyItemRequestSchema),
		async (c) => {
			const user = currentUser(c);
			const added = await addToCart(user.id, c.req.valid("json").itemId);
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
	/** POST /cart/checkout { expectedTotal?, recipientId? } (checkout_cart.php). */
	.post(
		"/cart/checkout",
		purchased(
			"Pay the whole cart with credits (optionally as a gift)",
			PRICE_CHANGED
		),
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
					b.expectedTotal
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
		purchased("Send a credits gift card"),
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
					b.offFeed
				)
			);
		}
	)
	/** POST /gifts/plus { itemId, recipientId } (buy_plus.php). */
	.post(
		"/gifts/plus",
		purchased("Send a Titan+ pass paid in gems"),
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
					b.offFeed
				)
			);
		}
	)
	/** POST /exppacks/buy { itemId } (buy_exppack.php). */
	.post(
		"/exppacks/buy",
		purchased("Buy an EXP pack with gems"),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", buyItemRequestSchema),
		async (c) =>
			c.json(
				await buyExpPack(
					currentUser(c).id,
					c.req.valid("json").itemId,
					requestKey(c)
				)
			)
	)
	/** POST /cheatcodes/buy { itemId } (gems, like EXP packs; used in game only). */
	.post(
		"/cheatcodes/buy",
		purchased("Buy a cheat code with gems"),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", buyItemRequestSchema),
		async (c) =>
			c.json(
				await buyCheatCode(
					currentUser(c).id,
					c.req.valid("json").itemId,
					requestKey(c)
				)
			)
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
