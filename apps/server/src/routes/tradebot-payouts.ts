// Work package: tradebot — gem withdrawals sent by the bot. Switched off until
// TRADEBOT_PAYOUTS_ENABLED is set and the start date has passed; staff deliver
// by hand until then. Mounted by ./tradebot.ts, behind the bot's signed auth
// and the staff role.
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	BOT_PAYOUT_STATES,
	botPayoutLeftoverSchema,
	botPayoutListSchema,
	botPayoutOpenSchema,
	botPayoutOrderSchema,
} from "@hype/contracts/bot-exchange";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { metalLookupSchema } from "@hype/contracts/withdrawal-requirements";
import { Hono } from "hono";
import { z } from "zod";

import { requireFreshSignIn } from "../lib/fresh-sign-in";
import {
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import type { TradebotConfig } from "../services/tradebot/config";
import { sendTestPayoutAlert } from "../services/tradebot/payout-alert";
import { reservedAssetIds } from "../services/tradebot/payout-order";
import { payoutRefused } from "../services/tradebot/payout-requirements";
import {
	claimPayout,
	payoutReady,
	recordPayoutAccepted,
	recordPayoutActive,
	recordPayoutSent,
	releasePayout,
	settlePayout,
} from "../services/tradebot/payouts";
import {
	adminListPayouts,
	approvePayout,
	takeBackPayout,
} from "../services/tradebot/payouts-admin";
import {
	listLeftoverOffers,
	listOpenPayouts,
} from "../services/tradebot/payouts-open";
import { listGemPaymentsBehind } from "../services/tradebot/refunds";
import { settleDebt } from "../services/tradebot/settle-debt";
import { botPayoutVerifyRoutes } from "./tradebot-payouts-verify";

const digits = /^\d{1,20}$/;
const offerId = z.string().regex(digits, "Invalid trade offer id");
const assetId = z.string().regex(digits, "Invalid asset id");
const tradeId = z.string().regex(digits, "Invalid trade id");
const reason = z.string().regex(/^[A-Z_]{2,40}$/, "Invalid reason");
const idParam = z.object({ id: objectId });
const tags = ["tradebot"];
/** `?items=1`: this bot can send picked items, so it is told about them too. */
const itemsQuery = validate(
	"query",
	z.object({ items: z.literal("1").optional() })
);
const claimBody = z.object({ items: z.boolean().default(false) });
/** Copies the bot must not pay a metal withdrawal with. */
const reserved = z.array(z.string());

/* ------------------------------ bot (signed) ------------------------------ */

export function botPayoutRoutes(config: TradebotConfig) {
	const routes = new Hono<AppEnv>();
	routes.route("/", botPayoutVerifyRoutes);

	routes.get(
		"/open",
		describe({
			response: z.object({
				payouts: z.array(botPayoutOpenSchema),
				reservedAssetIds: reserved,
			}),
			summary: "Withdrawals the bot has to finish, and the items they hold",
			tags,
		}),
		itemsQuery,
		async (c) => {
			const [payouts, held] = await Promise.all([
				listOpenPayouts(c.req.valid("query").items === "1"),
				reservedAssetIds(),
			]);
			return c.json({ payouts, reservedAssetIds: held });
		}
	);

	routes.get(
		"/leftovers",
		describe({
			response: z.object({ offers: z.array(botPayoutLeftoverSchema) }),
			summary: "Offers that pay no withdrawal and must not stay open",
			tags,
		}),
		itemsQuery,
		async (c) =>
			c.json({
				offers: await listLeftoverOffers(
					new Date(),
					c.req.valid("query").items === "1"
				),
			})
	);

	routes.post(
		"/claim",
		describe({
			errors: [
				{
					code: "PAYOUT_BUSY",
					description: "Another withdrawal is still being sent",
					status: 409,
				},
			],
			response: z.object({
				payout: botPayoutOrderSchema.nullable(),
				reservedAssetIds: reserved,
			}),
			summary: "Take the next approved withdrawal (null while switched off)",
			tags,
		}),
		async (c) => {
			// A bot from before picked items sends no body at all.
			const body = claimBody.safeParse(await c.req.json().catch(() => ({})));
			const payout = await claimPayout(
				config,
				new Date(),
				body.data?.items === true
			);
			if (payout) {
				c.get("log").set({
					tradebot: {
						action: "bot.payout.claim",
						items: payout.items?.length ?? 0,
						orderId: payout.orderId,
						refined: payout.refined,
					},
				});
			}
			return c.json({ payout, reservedAssetIds: await reservedAssetIds() });
		}
	);

	routes.get(
		"/:id/payments",
		describe({
			errors: [
				{
					code: "TOO_MANY_PAYMENTS",
					description: "More recent gem payments than the bot can check",
					status: 409,
				},
			],
			response: z.object({
				payments: z.array(
					z.object({
						orderId: z.string().nullable(),
						receivedAt: isoDateTimeSchema,
						tradeOfferId: z.string(),
					})
				),
			}),
			summary: "The player's recent gem payments, to read on Steam once more",
			tags,
		}),
		validate("param", idParam),
		async (c) =>
			c.json({ payments: await listGemPaymentsBehind(c.req.valid("param").id) })
	);

	routes.post(
		"/ready",
		describe({
			response: z.object({
				ready: z.boolean(),
				refused: z.boolean().optional(),
			}),
			summary:
				"Whether the bot may make the offer of a claimed withdrawal now, or (with tradeOfferId) has to take a sent one back",
			tags,
		}),
		validate(
			"json",
			z.object({ orderId: objectId, tradeOfferId: offerId.optional() })
		),
		async (c) => {
			const { orderId, tradeOfferId } = c.req.valid("json");
			if (!tradeOfferId) {
				return c.json(await payoutReady(orderId, config));
			}
			const answer = await payoutRefused(orderId, tradeOfferId);
			if (answer.refused) {
				c.get("log").set({
					tradebot: { action: "bot.payout.refused", orderId, tradeOfferId },
				});
			}
			return c.json(answer);
		}
	);

	routes.post(
		"/sent",
		describe({
			errors: [
				{
					code: "PAYOUT_MISMATCH",
					description: "The offer does not hold what the withdrawal says",
					status: 409,
				},
			],
			response: z.object({ recorded: z.literal(true) }),
			summary: "Record the Steam offer of a claimed withdrawal",
			tags,
		}),
		validate(
			"json",
			z.object({
				assetIds: z.array(assetId).min(1).max(1000),
				orderId: objectId,
				tradeOfferId: offerId,
			})
		),
		async (c) => {
			const input = c.req.valid("json");
			const result = await recordPayoutSent(input);
			c.get("log").set({
				tradebot: {
					action: "bot.payout.sent",
					items: input.assetIds.length,
					orderId: input.orderId,
					tradeOfferId: input.tradeOfferId,
				},
			});
			return c.json(result);
		}
	);

	routes.post(
		"/active",
		describe({
			response: z.object({ notified: z.boolean() }),
			summary: "The offer was confirmed; tell the player",
			tags,
		}),
		validate("json", z.object({ orderId: objectId, tradeOfferId: offerId })),
		async (c) => c.json(await recordPayoutActive(c.req.valid("json")))
	);

	routes.post(
		"/accepted",
		describe({
			response: z.object({ recorded: z.boolean() }),
			summary:
				"The player accepted and the trade has no end yet (held: Steam holds it)",
			tags,
		}),
		validate(
			"json",
			z.object({
				held: z.boolean(),
				orderId: objectId,
				tradeOfferId: offerId,
			})
		),
		async (c) => c.json(await recordPayoutAccepted(c.req.valid("json")))
	);

	routes.post(
		"/settle",
		describe({
			response: z.object({
				duplicate: z.boolean(),
				state: z.enum(BOT_PAYOUT_STATES),
			}),
			summary: "Final state of a withdrawal's offer: delivered or refunded",
			tags,
		}),
		validate(
			"json",
			z.discriminatedUnion("result", [
				z.object({
					orderId: objectId,
					result: z.literal("delivered"),
					tradeId,
					tradeOfferId: offerId,
					// Only a Complete exchange (ETradeStatus 3) is a delivery.
					tradeStatus: z.literal(3),
				}),
				z.object({
					orderId: objectId,
					reason,
					result: z.literal("failed"),
					tradeOfferId: offerId,
				}),
			])
		),
		async (c) => {
			const input = c.req.valid("json");
			const result = await settlePayout(input);
			c.get("log").set({
				tradebot: { action: "bot.payout.settle", ...input, ...result },
			});
			return c.json(result);
		}
	);

	routes.post(
		"/release",
		describe({
			response: z.object({ state: z.enum(BOT_PAYOUT_STATES) }),
			summary: "Give up a withdrawal: refund it or leave it to staff",
			tags,
		}),
		validate(
			"json",
			z.object({
				offerIds: z.array(offerId).max(50).optional(),
				orderId: objectId,
				reason,
			})
		),
		async (c) => {
			const input = c.req.valid("json");
			const result = await releasePayout(input);
			c.get("log").set({
				tradebot: { action: "bot.payout.release", ...input, ...result },
			});
			c.get("log").setLevel("warn");
			return c.json(result);
		}
	);

	return routes;
}

/* ---------------------------------- admin --------------------------------- */

export function adminPayoutRoutes(config: TradebotConfig) {
	const routes = new Hono<AppEnv>();
	const limit = rateLimit({
		key: "tradebot.payout",
		max: 60,
		windowMs: 60_000,
	});

	routes.get(
		"/",
		describe({
			response: botPayoutListSchema,
			summary: "Gem withdrawals and what the bot did for them",
			tags,
		}),
		async (c) =>
			c.json(
				await adminListPayouts(config, new Date(), String(currentUser(c).id))
			)
	);

	routes.post(
		"/test-alert",
		describe({
			errors: [
				{
					code: "ALERT_NOT_SENT",
					description: "Discord did not take the message",
					status: 503,
				},
			],
			response: z.object({ sent: z.literal(true) }),
			summary: "Send staff a withdrawal alert marked as a test",
			tags,
		}),
		rateLimit({ key: "tradebot.payout-test", max: 3, windowMs: 60_000 }),
		idempotent(),
		async (c) => c.json(await sendTestPayoutAlert(staffActorOf(c)))
	);

	routes.post(
		"/debts/settle",
		describe({
			errors: [
				{
					code: "DEBT_OWN",
					description: "Somebody else has to clear it",
					status: 403,
				},
				{
					code: "NOTHING_OWED",
					description: "The player owes nothing in this currency",
					status: 409,
				},
			],
			response: z.object({ settled: z.number() }),
			summary: "Clear what a player still owes from payments taken back",
			tags,
		}),
		requireRole("root"),
		limit,
		idempotent(),
		validate(
			"json",
			staffReasonSchema.extend({
				currency: z.enum(["credits", "gems"]),
				userId: objectId,
			})
		),
		async (c) => c.json(await settleDebt(c.req.valid("json"), staffActorOf(c)))
	);

	routes.post(
		"/:id/approve",
		describe({
			errors: [
				{
					code: "PAYOUT_OWN",
					description: "Another admin has to approve it",
					status: 403,
				},
				{
					code: "REAUTH_REQUIRED",
					description: "Needs a Steam sign-in from the last 10 minutes",
					status: 403,
				},
				{
					code: "PAYOUTS_OFF",
					description: "The bot does not send withdrawals yet",
					status: 503,
				},
				{
					code: "LOOKUP_REQUIRED",
					description:
						"A metal trade that staff confirmed by hand needs a look on Steam: send lookupNote, and its order in metalStillThere",
					status: 409,
				},
				{
					code: "LOOKUP_TOO_EARLY",
					description: "Steam can still take that metal trade back",
					status: 409,
				},
			],
			response: z.object({ approved: z.boolean() }),
			summary: "Let the bot send one withdrawal",
			tags,
		}),
		requireFreshSignIn,
		limit,
		idempotent(),
		validate("param", idParam),
		validate("json", metalLookupSchema),
		async (c) =>
			c.json(
				await approvePayout(
					c.req.valid("param").id,
					staffActorOf(c),
					config,
					new Date(),
					c.req.valid("json")
				)
			)
	);

	routes.post(
		"/:id/take-back",
		describe({
			errors: [
				{
					code: "PAYOUT_BUSY",
					description: "The bot is working on it",
					status: 409,
				},
			],
			response: z.object({ state: z.enum(["none", "review"]) }),
			summary: "Take a withdrawal back from the bot",
			tags,
		}),
		limit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await takeBackPayout(c.req.valid("param").id, staffActorOf(c)))
	);

	return routes;
}
