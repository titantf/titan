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
import { gemPack } from "../services/commerce/card-plan";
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
import { bundlesAdminRoutes } from "./commerce/bundles-admin";
import { cartChangeRoutes } from "./commerce/cart-changes";
import { colouredGemRoutes } from "./commerce/coloured-gems";
import {
	creatorCodeRoutes,
	creatorCodesAdminRoutes,
} from "./commerce/creator-codes";
import { dailySalesAdminRoutes } from "./commerce/daily-sales-admin";
import { exchangeRoutes } from "./commerce/exchange";
import { favouriteRoutes } from "./commerce/favourites";
import { hubRoutes } from "./commerce/hub";
import { polarProductIds } from "./commerce/integrations";
import { plusRoutes } from "./commerce/plus";
import { shopRoutes } from "./commerce/shop";
import { shopSeasonalRoutes } from "./commerce/shop-seasonal";
import { supplyRoutes } from "./commerce/supply";
import { supplyAdminRoutes } from "./commerce/supply-admin";
import { ticketRoutes } from "./commerce/tickets";
import { voucherRoutes, vouchersAdminRoutes } from "./commerce/vouchers";
import { wishlistRoutes } from "./commerce/wishlist";

// Polar webhooks (verified by Better Auth) call into the commerce services;
// a charge or renewal of a banned player is then flagged for staff.
registerPolarFulfilment(
	withBannedChargeBackstop(
		createPolarFulfilment(polarProductIds),
		polarProductIds
	)
);

export const commerceRoutes = new Hono<AppEnv>()
	/** GET /meta → exchange rates, links and the gem pack used by the UI. */
	.get("/meta", async (c) => {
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
			/** Gems sold by card; null when they are not. */
			gemPack: await gemPack(polarProductIds.gems),
			sellGemCreditCents: SELL_GEM_CREDIT_CENTS,
			steamGroupUrl: STEAM_GROUP_URL,
			tradeUrl: SITE_TRADE_URL,
			withdrawGemsPerRefined: WITHDRAW_GEMS_PER_REFINED,
		});
	})
	.route("/", shopRoutes)
	.route("/", cartChangeRoutes)
	.route("/", shopSeasonalRoutes)
	.route("/", favouriteRoutes)
	.route("/", plusRoutes)
	.route("/", exchangeRoutes)
	.route("/", hubRoutes)
	.route("/", supplyRoutes)
	.route("/", ticketRoutes)
	.route("/", colouredGemRoutes)
	.route("/", creatorCodeRoutes)
	.route("/", voucherRoutes)
	.route("/", wishlistRoutes)
	.route("/admin/bundles", bundlesAdminRoutes)
	.route("/admin/creator-codes", creatorCodesAdminRoutes)
	.route("/admin/daily-sales", dailySalesAdminRoutes)
	.route("/admin/supply", supplyAdminRoutes)
	.route("/admin/vouchers", vouchersAdminRoutes)
	/** GET /billing → payment history (payments.php). */
	.get("/billing", requireUser, async (c) =>
		c.json(await billingHistory(currentUser(c).id))
	)
	.route("/admin", commerceAdminRoutes);
