// Shop, cart, gift shop, EXP packs, cheat codes and promo codes. Every spend route is
// idempotent on the Idempotency-Key header (also the purchase request id).
import {
	buyItemRequestSchema,
	cartCheckoutRequestSchema,
	giftRequestSchema,
	itemRefSchema,
	purchaseResultSchema,
} from "@hype/contracts/commerce";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	cacheFor,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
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
import {
	buyCheatCode,
	buyExpPack,
	buyGiftCard,
	buyItem,
	buyPlusGift,
} from "../../services/commerce/shop";
import { searchRecipients } from "../../services/commerce/users";
import { purchaseLimit, requestKey } from "./common";

const cartLimit = rateLimit({
	key: "commerce.cart",
	max: 60,
	windowMs: 60_000,
});
const itemParam = z.object({ id: itemRefSchema });
const purchased = (summary: string) =>
	describe({ response: purchaseResultSchema, summary, tags: ["commerce"] });

export const shopRoutes = new Hono<AppEnv>()
	/** GET /shop/items?category&search&order=1..8&page&limit (load_shop_items.php). */
	.get(
		"/shop/items",
		validate(
			"query",
			z.object({
				category: z.enum(SHOP_CATEGORIES).default("Any"),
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
	/** POST /shop/buy { itemId } (buy_item.php). */
	.post(
		"/shop/buy",
		purchased("Buy one shop item with credits"),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", buyItemRequestSchema),
		async (c) =>
			c.json(
				await buyItem(
					currentUser(c).id,
					c.req.valid("json").itemId,
					requestKey(c)
				)
			)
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
	/** POST /cart/checkout { recipientId? } (checkout_cart.php). */
	.post(
		"/cart/checkout",
		purchased("Pay the whole cart with credits (optionally as a gift)"),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", cartCheckoutRequestSchema),
		async (c) =>
			c.json(
				await checkoutCart(
					currentUser(c).id,
					requestKey(c),
					c.req.valid("json").recipientId
				)
			)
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
					requestKey(c)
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
					requestKey(c)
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
	/** GET /recipients?q= (gift recipient search, 3+ characters). */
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
		async (c) =>
			c.json({ items: await searchRecipients(c.req.valid("query").q) })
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
