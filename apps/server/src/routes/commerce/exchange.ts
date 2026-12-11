// Gems exchange: dashboard, history, sell / withdraw (idempotent on the
// Idempotency-Key header) and TF2 items paid by card (server-created Polar
// checkout).
import {
	checkoutResponseSchema,
	exchangeSellRequestSchema,
	exchangeWithdrawRequestSchema,
	tf2OrderRequestSchema,
} from "@hype/contracts/commerce";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { cacheFor, currentUser, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import { startExchangeCheckout } from "../../services/commerce/checkout";
import {
	exchangeOverview,
	getStock,
	orderHistory,
	sellGems,
	withdrawGems,
} from "../../services/commerce/exchange";
import { createTf2Order } from "../../services/commerce/exchange-tf2";
import { purchaseLimit, requestKey } from "./common";
import { createPolarCheckout, polarProductIds } from "./integrations";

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
	/** POST /exchange/withdraw { refined } (withdraw.php / gems.php buy_items). */
	.post(
		"/exchange/withdraw",
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", exchangeWithdrawRequestSchema),
		async (c) =>
			c.json(
				await withdrawGems(
					currentUser(c).id,
					c.req.valid("json").refined,
					requestKey(c)
				)
			)
	)
	/** POST /exchange/tf2 { type: key|refined, quantity } → Polar checkout url (keys.php / ref.php). */
	.post(
		"/exchange/tf2",
		describe({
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
			const order = await createTf2Order(user.id, b.type, b.quantity);
			const { url } = await startExchangeCheckout(
				order,
				user.id,
				polarProductIds,
				createPolarCheckout
			);
			return c.json({ order, url });
		}
	);
