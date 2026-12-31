// Titan Plus page data + free trial, and real-money checkouts (Titan+, gift
// cards, EXP packs, gems). Cosmetic settings live in core (/api/core/settings).
import {
	checkoutIdSchema,
	checkoutRequestSchema,
	checkoutResponseSchema,
	checkoutStatusSchema,
} from "@hype/contracts/commerce";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { cardPlan } from "../../services/commerce/card-plan";
import { startCheckout } from "../../services/commerce/checkout";
import { checkoutStatus } from "../../services/commerce/checkout-status";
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
import { isSteamGroupMember } from "../../services/commerce/steam-group";
import { plusDiscord } from "../../services/discord-bot/plus-role";
import { checkRolesOfUserNow } from "../../services/discord-bot/role-nudge";
import { purchaseLimit } from "./common";
import {
	createPolarCheckout,
	getPolarCheckout,
	polarProductIds,
} from "./integrations";

/** The success page asks every few seconds while a payment is on its way. */
const checkoutStatusLimit = rateLimit({
	key: "commerce.checkout.read",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

export const plusRoutes = new Hono<AppEnv>()
	/** GET /plus → public page data (+ viewer status when signed in). */
	.get("/plus", async (c) => {
		const user = c.get("user");
		const [top, goal, status, plan] = await Promise.all([
			topSubscribers(10),
			monthlyGoal(),
			user ? plusStatus(user.id).catch(() => null) : Promise.resolve(null),
			cardPlan(polarProductIds.titanPlus),
		]);
		return c.json({
			cardPlan: plan,
			checkoutAvailable: Boolean(polarProductIds.titanPlus),
			goal,
			status,
			steamGroupUrl: STEAM_GROUP_URL,
			topSubscribers: top,
			tradeUrl: SITE_TRADE_URL,
		});
	})
	/**
	 * GET /plus/discord → the Titan+ page's Discord row (#964): the linked
	 * Discord name and the Titan+ role as the bot last reported it.
	 */
	.get(
		"/plus/discord",
		describe({
			description:
				"Your linked Discord account and your Titan+ role on the community server. role: given (the bot gave it), pending (a check is due), absent (not in the server), failed (Discord refused; tried again within the hour), off (no Titan+ role is set up); null while unlinked or without Titan+. username is null on links made before usernames were kept.",
			response: z.object({
				linkEnabled: z.boolean(),
				linked: z.object({ username: z.string().nullable() }).nullable(),
				plusActive: z.boolean(),
				role: z
					.enum(["absent", "failed", "given", "off", "pending"])
					.nullable(),
			}),
			summary: "Your Discord link and Titan+ role",
			tags: ["commerce"],
		}),
		requireUser,
		async (c) => c.json(await plusDiscord(currentUser(c).id))
	)
	/** POST /plus/discord/check → the bot looks at your roles on its next round. */
	.post(
		"/plus/discord/check",
		describe({
			description:
				"Asks the Discord bot to compare your roles again on its next round (about a minute). Does nothing while role sync is off or Discord is not linked.",
			response: z.object({ ok: z.boolean() }),
			summary: "Check your Discord roles again",
			tags: ["commerce"],
		}),
		requireUser,
		rateLimit({ key: "commerce.plus-discord", max: 5, windowMs: 10 * 60_000 }),
		async (c) => {
			await checkRolesOfUserNow(currentUser(c).id);
			return c.json({ ok: true });
		}
	)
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
			summary:
				"Start a card checkout for Titan+, a gift card, an EXP pack or gems",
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
					createPolarCheckout,
					getPolarCheckout
				)
			);
		}
	)
	/** GET /checkouts/:checkoutId → where my card checkout stands. */
	.get(
		"/checkouts/:checkoutId",
		describe({
			description:
				"Where one of your own card checkouts stands, by the checkout id in the return address. waiting: the payment has not reached us yet. paid: a TF2 order is paid and staff still send the items. delivered, failed and refunded are final.",
			errors: [{ code: "CHECKOUT_NOT_FOUND", status: 404 }],
			response: checkoutStatusSchema,
			summary: "Status of your card checkout",
			tags: ["commerce"],
		}),
		requireUser,
		checkoutStatusLimit,
		validate("param", z.object({ checkoutId: checkoutIdSchema })),
		async (c) =>
			c.json(
				await checkoutStatus(currentUser(c).id, c.req.valid("param").checkoutId)
			)
	);
