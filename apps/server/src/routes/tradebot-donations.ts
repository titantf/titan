// Work package: tradebot — items given to the bot for nothing. The bot asks
// before it accepts an offer that names no order, and reports the trade.
// Mounted by ./tradebot.ts, behind the bot's signed auth and the staff role.
import {
	botDonationDecisionSchema,
	botDonationSchema,
	botOfferItemSchema,
} from "@hype/contracts/bot-exchange";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import {
	adminListDonations,
	completeDonation,
	decideDonation,
	listPendingDonations,
	releaseDonation,
} from "../services/tradebot/donations";

const tradeOfferId = z.string().regex(/^\d{1,20}$/, "Invalid trade offer id");

/* ------------------------------ bot (signed) ------------------------------ */

export const botDonationRoutes = new Hono<AppEnv>();

botDonationRoutes.post(
	"/decide",
	describe({
		errors: [
			{
				code: "OFFER_ALREADY_PROCESSED",
				description: "The offer belongs to an order",
				status: 409,
			},
		],
		response: botDonationDecisionSchema,
		summary: "Decide on a trade offer that names no order",
		tags: ["tradebot"],
	}),
	validate(
		"json",
		z.object({
			items: z.array(botOfferItemSchema).min(1).max(1000),
			message: z.string().max(1000),
			partner: z.string().refine(isSteamId64, "Invalid SteamID64"),
			/** When the offer was made on Steam, if the bot knows. */
			sentAt: isoDateTimeSchema.optional(),
			tradeOfferId,
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await decideDonation(input);
		c.get("log").set({
			tradebot: {
				action: "bot.donation.decide",
				decision: result.action,
				items: input.items.length,
				partner: input.partner,
				reason: result.reason,
				tradeOfferId: input.tradeOfferId,
			},
		});
		return c.json(result);
	}
);

botDonationRoutes.post(
	"/complete",
	describe({
		response: z.object({ duplicate: z.boolean() }),
		summary: "Record a donation whose Steam trade is complete",
		tags: ["tradebot"],
	}),
	validate(
		"json",
		z.object({
			receivedAt: isoDateTimeSchema,
			tradeId: z.string().regex(/^\d{1,20}$/, "Invalid trade id"),
			tradeOfferId,
			// Only a Complete exchange (ETradeStatus 3) is a donation.
			tradeStatus: z.literal(3),
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await completeDonation(input);
		c.get("log").set({
			tradebot: {
				action: "bot.donation.complete",
				tradeOfferId: input.tradeOfferId,
				...result,
			},
		});
		return c.json(result);
	}
);

botDonationRoutes.post(
	"/release",
	describe({
		response: z.object({ released: z.boolean() }),
		summary: "Drop a donation whose trade did not complete",
		tags: ["tradebot"],
	}),
	validate(
		"json",
		z.object({
			reason: z.string().regex(/^[A-Z_]{2,40}$/, "Invalid reason"),
			tradeOfferId,
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await releaseDonation(input);
		c.get("log").set({
			tradebot: { action: "bot.donation.release", ...input, ...result },
		});
		return c.json(result);
	}
);

botDonationRoutes.get(
	"/pending",
	describe({
		response: z.object({
			donations: z.array(
				z.object({
					createdAt: isoDateTimeSchema,
					partner: z.string(),
					tradeOfferId: z.string(),
				})
			),
		}),
		summary: "Donations the bot has not reported yet",
		tags: ["tradebot"],
	}),
	async (c) => c.json({ donations: await listPendingDonations() })
);

/* ---------------------------------- admin --------------------------------- */

export const adminDonationRoutes = new Hono<AppEnv>();

adminDonationRoutes.get(
	"/",
	describe({
		response: z.object({
			items: z.array(
				botDonationSchema.extend({
					name: z.string(),
					steamId: z.string(),
					/** null: no account on the site. */
					userId: z.string().nullable(),
				})
			),
			limit: z.number().int(),
			page: z.number().int(),
			pages: z.number().int(),
			total: z.number().int(),
		}),
		summary: "List the items given to the trade bot",
		tags: ["tradebot"],
	}),
	validate(
		"query",
		z.object({
			limit: z.coerce.number().int().min(1).max(100).optional(),
			page: z.coerce.number().int().min(1).optional(),
		})
	),
	async (c) => c.json(await adminListDonations(c.req.valid("query")))
);
