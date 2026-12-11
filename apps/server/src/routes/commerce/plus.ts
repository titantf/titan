// Titan Plus page data + free trial, and real-money checkouts (Titan+, gift
// cards, EXP packs). Cosmetic settings live in core (/api/core/settings).
import {
	checkoutRequestSchema,
	checkoutResponseSchema,
} from "@hype/contracts/commerce";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { startCheckout } from "../../services/commerce/checkout";
import {
	SITE_TRADE_URL,
	STEAM_GROUP_URL,
} from "../../services/commerce/constants";
import {
	claimFreeTrial,
	monthlyGoal,
	plusStatus,
	topSubscribers,
} from "../../services/commerce/plus";
import { purchaseLimit } from "./common";
import {
	createPolarCheckout,
	isSteamGroupMember,
	polarProductIds,
} from "./integrations";

export const plusRoutes = new Hono<AppEnv>()
	/** GET /plus → public page data (+ viewer status when signed in). */
	.get("/plus", async (c) => {
		const user = c.get("user");
		const [top, goal, status] = await Promise.all([
			topSubscribers(10),
			monthlyGoal(),
			user ? plusStatus(user.id).catch(() => null) : Promise.resolve(null),
		]);
		return c.json({
			checkoutAvailable: Boolean(polarProductIds.titanPlus),
			goal,
			status,
			steamGroupUrl: STEAM_GROUP_URL,
			topSubscribers: top,
			tradeUrl: SITE_TRADE_URL,
		});
	})
	/** POST /plus/trial (plus.php plus_trial). */
	.post(
		"/plus/trial",
		requireUser,
		rateLimit({ key: "commerce.trial", max: 5, windowMs: 60_000 }),
		idempotent(),
		async (c) =>
			c.json(await claimFreeTrial(currentUser(c).id, isSteamGroupMember))
	)
	/**
	 * POST /checkout { slug, recipientId? } → { url }. Replaces Better Auth's
	 * client-driven `/api/auth/checkout`: product, price, metadata, return URL,
	 * discount codes (off) and trials (off) are chosen here.
	 */
	.post(
		"/checkout",
		describe({
			response: checkoutResponseSchema,
			summary: "Start a card checkout for Titan+, a gift card or an EXP pack",
			tags: ["commerce"],
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("json", checkoutRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			return c.json(
				await startCheckout(
					{
						recipientId: b.recipientId,
						slug: b.slug,
						userId: currentUser(c).id,
					},
					polarProductIds,
					createPolarCheckout
				)
			);
		}
	);
