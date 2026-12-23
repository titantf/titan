// Work package: commerce
//
// Shop, cart, Titan Plus, gift cards, EXP packs, coupons/promotions, orders,
// gems exchange (Polar). Mounted at /api/commerce by ./index.ts (pre-wired).
// Business logic lives in ../services/commerce/*; the routers in ./commerce/*
// are HTTP only.
import { registerPolarFulfilment } from "@hype/auth/lib/polar-hooks";
import { Hono } from "hono";

import { type AppEnv, cacheFor, currentUser, requireUser } from "../lib/http";
import { withBannedChargeBackstop } from "../services/commerce/banned-charges";
import { billingHistory } from "../services/commerce/billing";
import {
	BUY_GEMS_PER_REFINED,
	SELL_GEM_CREDIT_CENTS,
	SHOP_CATEGORIES,
	SITE_TRADE_URL,
	STEAM_GROUP_URL,
	WITHDRAW_GEMS_PER_REFINED,
} from "../services/commerce/constants";
import { createPolarFulfilment } from "../services/commerce/polar";
import { commerceAdminRoutes } from "./commerce/admin";
import { dailySalesAdminRoutes } from "./commerce/daily-sales-admin";
import { exchangeRoutes } from "./commerce/exchange";
import { favouriteRoutes } from "./commerce/favourites";
import { hubRoutes } from "./commerce/hub";
import { polarProductIds } from "./commerce/integrations";
import { plusRoutes } from "./commerce/plus";
import { shopRoutes } from "./commerce/shop";
import { supplyRoutes } from "./commerce/supply";
import { supplyAdminRoutes } from "./commerce/supply-admin";
import { ticketRoutes } from "./commerce/tickets";

// Polar webhooks (verified by Better Auth) call into the commerce services;
// a charge or renewal of a banned player is then flagged for staff.
registerPolarFulfilment(
	withBannedChargeBackstop(
		createPolarFulfilment(polarProductIds),
		polarProductIds
	)
);

export const commerceRoutes = new Hono<AppEnv>()
	/** GET /meta → static exchange rates / links used by the UI. */
	.get("/meta", (c) => {
		cacheFor(c, 300);
		return c.json({
			buyGemsPerRefined: BUY_GEMS_PER_REFINED,
			categories: SHOP_CATEGORIES,
			checkout: {
				exchange: Boolean(polarProductIds.exchange),
				expPack: Boolean(polarProductIds.expPack),
				giftcard: Boolean(polarProductIds.giftcard),
				titanPlus: Boolean(polarProductIds.titanPlus),
			},
			sellGemCreditCents: SELL_GEM_CREDIT_CENTS,
			steamGroupUrl: STEAM_GROUP_URL,
			tradeUrl: SITE_TRADE_URL,
			withdrawGemsPerRefined: WITHDRAW_GEMS_PER_REFINED,
		});
	})
	.route("/", shopRoutes)
	.route("/", favouriteRoutes)
	.route("/", plusRoutes)
	.route("/", exchangeRoutes)
	.route("/", hubRoutes)
	.route("/", supplyRoutes)
	.route("/", ticketRoutes)
	.route("/admin/daily-sales", dailySalesAdminRoutes)
	.route("/admin/supply", supplyAdminRoutes)
	/** GET /billing → payment history (payments.php). */
	.get("/billing", requireUser, async (c) =>
		c.json(await billingHistory(currentUser(c).id))
	)
	.route("/admin", commerceAdminRoutes);
