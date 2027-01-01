// Gems exchange: dashboard, history, sell / withdraw (idempotent on the
// Idempotency-Key header) and TF2 items paid by card (server-created Polar
// checkout).
import {
	autoExchangeRequestSchema,
	autoExchangeViewSchema,
} from "@hype/contracts/auto-exchange-schemas";
import {
	checkoutResponseSchema,
	exchangeSellRequestSchema,
	exchangeWithdrawRequestSchema,
	tf2OrderRequestSchema,
} from "@hype/contracts/commerce";
import {
	hubIdSchema,
	withdrawalCancelResultSchema,
} from "@hype/contracts/exchange-hub";
import {
	exchangeOrderItemSchema,
	itemOrderDeliverySchema,
	withdrawItemsRequestSchema,
	withdrawStockSchema,
} from "@hype/contracts/item-withdrawals";
import { withdrawalRequirementsResponse } from "@hype/contracts/withdrawal-requirements";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	cacheFor,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import {
	autoExchangeOf,
	saveAutoExchange,
} from "../../services/commerce/auto-exchange";
import { startExchangeCheckout } from "../../services/commerce/checkout";
import {
	exchangeOverview,
	getStock,
	orderHistory,
	requestMetalWithdrawal,
	sellGems,
} from "../../services/commerce/exchange";
import { cancelWithdrawal } from "../../services/commerce/exchange-cancel";
import { createTf2Order } from "../../services/commerce/exchange-tf2";
import {
	readBotItems,
	sharedBotItems,
	withdrawStock,
} from "../../services/commerce/item-stock";
import { withdrawItems } from "../../services/commerce/item-withdraw";
import { withdrawalRequirements } from "../../services/commerce/withdrawal-rules";
import { liveTradebotConfig } from "../../services/tradebot/config";
import { purchaseLimit, requestKey } from "./common";
import { createPolarCheckout, polarProductIds } from "./integrations";

/** Reading the requirements may ask Steam about the player. */
const requirementsLimit = rateLimit({
	key: "commerce.requirements.read",
	max: 30,
	store: "memory",
	windowMs: 60_000,
});

/** Reading the items may ask Steam and reads a price for each. */
const itemsLimit = rateLimit({
	key: "commerce.items.read",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

/** Reading and saving the automatic exchange. */
const autoReadLimit = rateLimit({
	key: "commerce.auto-exchange.read",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});
const autoWriteLimit = rateLimit({
	key: "commerce.auto-exchange.write",
	max: 20,
	windowMs: 60_000,
});

const tradebot = liveTradebotConfig(ENV);

export const exchangeRoutes = new Hono<AppEnv>()
	/** GET /exchange → dashboard (wallets, stats, recent 4, stock, queue). */
	.get("/exchange", requireUser, async (c) =>
		c.json(await exchangeOverview(currentUser(c).id))
	)
	/** GET /exchange/stock (public: key/refined price + quantity). */
	.get("/exchange/stock", async (c) => {
		cacheFor(c, 15);
		return c.json(await getStock());
	})
	/** GET /exchange/items (public: the TF2 items the bot has, with prices in gems). */
	.get(
		"/exchange/items",
		describe({
			response: withdrawStockSchema,
			summary: "TF2 items that can be withdrawn for gems, and their prices",
			tags: ["commerce"],
		}),
		itemsLimit,
		async (c) => c.json(await withdrawStock(tradebot, sharedBotItems))
	)
	/**
	 * GET /exchange/orders?view=history|pending|all&q&page&limit. `q` keeps
	 * the orders of the view whose type, status or number holds every word.
	 */
	.get(
		"/exchange/orders",
		requireUser,
		validate(
			"query",
			z.object({
				limit: z.coerce.number().int().min(1).max(100).default(50),
				page: z.coerce.number().int().min(1).max(10_000).default(1),
				q: listSearchQ,
				view: z.enum(["history", "pending", "all"]).default("all"),
			})
		),
		async (c) => {
			const q = c.req.valid("query");
			return c.json(
				await orderHistory(currentUser(c).id, q.view, q.page, q.limit, q.q)
			);
		}
	)
	/** GET /exchange/requirements: what I still need before I may withdraw (#1695). */
	.get(
		"/exchange/requirements",
		describe({
			response: withdrawalRequirementsResponse,
			summary: "What the player needs to withdraw metal, and what is missing",
			tags: ["commerce"],
		}),
		requireUser,
		requirementsLimit,
		async (c) => c.json(await withdrawalRequirements(currentUser(c).id))
	)
	/** POST /exchange/sell { gems } (sell.php / gems.php convert). */
	.post(
		"/exchange/sell",
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", exchangeSellRequestSchema),
		async (c) =>
			c.json(
				await sellGems(
					currentUser(c).id,
					c.req.valid("json").gems,
					requestKey(c)
				)
			)
	)
	/** GET /exchange/auto: my automatic exchange, its next run and history (#243). */
	.get(
		"/exchange/auto",
		describe({
			response: autoExchangeViewSchema,
			summary: "The player's automatic exchange of gems for credits",
			tags: ["commerce"],
		}),
		requireUser,
		autoReadLimit,
		async (c) => c.json(await autoExchangeOf(currentUser(c).id))
	)
	/**
	 * PUT /exchange/auto { on: true, rule, keep, rateCents } or { on: false }.
	 * Off until the player turns it on, at the rate the page showed them.
	 */
	.put(
		"/exchange/auto",
		describe({
			errors: [
				{ code: "BANNED", status: 403 },
				{ code: "PRICE_CHANGED", status: 409 },
			],
			response: autoExchangeViewSchema,
			summary: "Turn the automatic exchange of gems for credits on or off",
			tags: ["commerce"],
		}),
		requireUser,
		autoWriteLimit,
		idempotent({ required: false }),
		validate("json", autoExchangeRequestSchema),
		async (c) =>
			c.json(await saveAutoExchange(currentUser(c).id, c.req.valid("json")))
	)
	/**
	 * POST /exchange/withdraw { refined } (withdraw.php / gems.php buy_items).
	 * New orders are paused (#524): see `requestMetalWithdrawal`.
	 */
	.post(
		"/exchange/withdraw",
		describe({
			errors: [{ code: "WITHDRAWALS_PAUSED", status: 503 }],
			summary: "Withdraw gems as refined metal (new orders are paused)",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", exchangeWithdrawRequestSchema),
		async (c) =>
			c.json(
				await requestMetalWithdrawal(
					currentUser(c).id,
					c.req.valid("json").refined,
					requestKey(c)
				)
			)
	)
	/**
	 * POST /exchange/withdraw-items { items: [{ key, quantity }], total } (#524):
	 * hold these TF2 items and take their gems, once. `total` is what the
	 * player saw; a higher price now is refused.
	 */
	.post(
		"/exchange/withdraw-items",
		describe({
			errors: [
				{ code: "TRADE_URL_REQUIRED", status: 400 },
				{ code: "ORDER_TOO_LARGE", status: 400 },
				{ code: "REQUIREMENTS_NOT_MET", status: 403 },
				{ code: "DELETION_STARTED", status: 409 },
				{ code: "ITEMS_TAKEN", status: 409 },
				{ code: "PRICE_CHANGED", status: 409 },
				{ code: "ITEM_DELIVERY_CLOSED", status: 503 },
				{ code: "STOCK_UNAVAILABLE", status: 503 },
			],
			response: z.object({
				gems: z.number().int().nullable(),
				order: z.looseObject({
					delivery: itemOrderDeliverySchema.nullable(),
					id: z.string(),
					items: z.array(exchangeOrderItemSchema),
				}),
				replayed: z.boolean(),
			}),
			summary: "Withdraw gems as picked TF2 items",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", withdrawItemsRequestSchema),
		async (c) =>
			c.json(
				await withdrawItems(
					tradebot,
					currentUser(c).id,
					c.req.valid("json"),
					requestKey(c)
				)
			)
	)
	/**
	 * POST /exchange/orders/:id/cancel (#209): take back a gem withdrawal that
	 * no staff member or trade bot has started on; the gems come back once.
	 */
	.post(
		"/exchange/orders/:id/cancel",
		describe({
			errors: [
				{ code: "ORDER_NOT_FOUND", status: 404 },
				{ code: "ORDER_NOT_CANCELLABLE", status: 409 },
			],
			response: withdrawalCancelResultSchema,
			summary: "Cancel a gem withdrawal still waiting in the staff queue",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		validate("param", z.object({ id: hubIdSchema })),
		async (c) =>
			c.json(await cancelWithdrawal(currentUser(c).id, c.req.valid("param").id))
	)
	/** POST /exchange/tf2 { type: key|refined, quantity } → Polar checkout url (keys.php / ref.php). */
	.post(
		"/exchange/tf2",
		describe({
			errors: [{ code: "TRADE_URL_REQUIRED", status: 400 }],
			response: checkoutResponseSchema.extend({ order: z.unknown() }),
			summary: "Order TF2 keys / refined and get a card checkout URL",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", tf2OrderRequestSchema),
		async (c) => {
			const user = currentUser(c);
			const b = c.req.valid("json");
			const order = await createTf2Order(
				user.id,
				b.type,
				b.quantity,
				await readBotItems(tradebot)
			);
			const { url } = await startExchangeCheckout(
				order,
				user.id,
				polarProductIds,
				createPolarCheckout
			);
			return c.json({ order, url });
		}
	);
