// Work package: tradebot â€” the bot's later looks at withdrawals it delivered:
// did Steam take the trade back? Mounted by ./tradebot-payouts.ts, behind the
// bot's signed auth. Works while new withdrawals are switched off.
import { botPayoutDeliveredSchema } from "@hype/contracts/bot-exchange";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, objectId, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import {
	listDeliveredPayouts,
	recordPayoutVerification,
} from "../services/tradebot/payouts-verify";

const tags = ["tradebot"];
/** ETradeStatus and ETradeOfferState. */
const steamState = z.number().int().min(0).max(64);

export const botPayoutVerifyRoutes = new Hono<AppEnv>();

botPayoutVerifyRoutes.get(
	"/delivered",
	describe({
		response: z.object({ payouts: z.array(botPayoutDeliveredSchema) }),
		summary: "Delivered withdrawals whose trade is due for another look",
		tags,
	}),
	async (c) => c.json({ payouts: await listDeliveredPayouts() })
);

botPayoutVerifyRoutes.post(
	"/verify",
	describe({
		errors: [
			{
				code: "PAYOUT_NOT_DELIVERED",
				description: "This offer did not deliver the withdrawal",
				status: 409,
			},
		],
		response: z.object({ reversed: z.boolean() }),
		summary: "The trade of a delivered withdrawal now: does it still stand",
		tags,
	}),
	validate(
		"json",
		z.object({
			offerState: steamState.optional(),
			orderId: objectId,
			tradeOfferId: z.string().regex(/^\d{1,20}$/, "Invalid trade offer id"),
			tradeStatus: steamState,
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await recordPayoutVerification(input);
		c.get("log").set({
			tradebot: { action: "bot.payout.verify", ...input, ...result },
		});
		if (result.reversed) {
			c.get("log").setLevel("warn");
		}
		return c.json(result);
	}
);
