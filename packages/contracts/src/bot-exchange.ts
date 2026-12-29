// The trade bot in the Gems exchange (/bank): what a player can give and get,
// the order they pay with a Steam trade offer, and the items they donated.
// Shared by the API server and the web app. Credits are integer cents.
import { z } from "zod";

import { BOT_ITEMS } from "./bot-exchange-limits";
import { METAL_ORDER_MAX_REFINED } from "./exchange-hub";
import { exchangeOrderItemSchema } from "./item-withdrawals";
import { withdrawalRequirementSchema } from "./withdrawal-requirements";

export {
	BOT_ITEM_NAMES,
	BOT_ITEMS,
	BOT_PRODUCTS,
	type BotItem,
	type BotProduct,
} from "./bot-exchange-limits";

/** Most keys one order may ask for. */
export const BOT_ORDER_MAX_KEYS = 100;

/** Who makes the Steam offer: the bot sends one to accept, or the player sends the items with the code. */
export const BOT_ORDER_WAYS = ["bot", "self"] as const;
export type BotOrderWay = (typeof BOT_ORDER_WAYS)[number];
/** Why the bot sends no offer now: switched off, not there, or as many are open as may be. */
export type BotOffersOff = "busy" | "off" | "offline";
/** Without a choice the bot sends one whenever it can. */
const way = z.enum(BOT_ORDER_WAYS).optional();

/** Titan+ is asked for in months (paid with keys), gems and credits in items. */
export const botOrderRequestSchema = z.union([
	z.object({
		amount: z.number().int().positive().max(METAL_ORDER_MAX_REFINED),
		give: z.enum(BOT_ITEMS),
		want: z.enum(["gems", "credits"]),
		way,
	}),
	z.object({ months: z.number().int().positive().max(120), way }),
]);
export type BotOrderRequest = z.infer<typeof botOrderRequestSchema>;

/** What the bot pays right now (part of GET /api/tradebot/config). */
export interface BotRates {
	/** Credits for metal come in these packages only. */
	creditPackages: { creditsCents: number; refined: number }[];
	/** 0 = keys cannot be traded for gems (no price is set). */
	gemsPerKey: number;
	gemsPerRefined: number;
	maxKeys: number;
	maxRefined: number;
}

/** An item the bot sees in an offer. */
export const botOfferItemSchema = z.object({
	assetId: z.string().regex(/^\d{1,20}$/, "Invalid asset id"),
	/** What the bot recognised it as; `other` has no price here. */
	kind: z.enum([...BOT_ITEMS, "other"]),
	name: z.string().trim().min(1).max(200),
});
export type BotOfferItem = z.infer<typeof botOfferItemSchema>;

export const botDonationSchema = z.object({
	at: z.iso.datetime(),
	id: z.string(),
	items: z.array(z.object({ count: z.number().int(), name: z.string() })),
	/** Steam took the items back from the bot after the trade. */
	reversed: z.boolean(),
	/** Items without a price on the site: counted, never valued. */
	unpricedItems: z.number().int(),
	/** Keys and refined at the site's price, USD cents. */
	valueCents: z.number().int(),
});
export type BotDonation = z.infer<typeof botDonationSchema>;

/** What became of the player's newest gift offer. */
export const botGiftOfferSchema = z.object({
	at: z.iso.datetime(),
	id: z.string(),
	/** Why the bot did not keep it; null unless `refused`. */
	message: z.string().nullable(),
	state: z.enum(["accepting", "received", "refused"]),
});
export type BotGiftOffer = z.infer<typeof botGiftOfferSchema>;

export const botDonationsSchema = z.object({
	items: z.array(botDonationSchema),
	/** The newest offer without an order in the last hour, or null. */
	latest: botGiftOfferSchema.nullable(),
	total: z.number().int(),
	valueCents: z.number().int(),
});
export type BotDonations = z.infer<typeof botDonationsSchema>;

/** The server's answer about an offer that names no order. */
export const botDonationDecisionSchema = z.object({
	/** `done` = this offer was already recorded. */
	action: z.enum(["accept", "decline", "done"]),
	/** Why it must be declined. */
	reason: z.string().optional(),
});
export type BotDonationDecision = z.infer<typeof botDonationDecisionSchema>;

/* ------------------------- withdrawals by the bot ------------------------- */

/** Where a withdrawal is that staff handed to the bot. */
export const BOT_PAYOUT_STATES = [
	"approved",
	"sending",
	"sent",
	"done",
	"returned",
	"reversed",
	"review",
] as const;
export type BotPayoutState = (typeof BOT_PAYOUT_STATES)[number];

/** The bot stopped before it made an offer: staff may hand the withdrawal over again. */
export const BOT_PAYOUT_RETRY_REASONS = [
	"BOT_ESCROW",
	"NO_METAL",
	"NOT_PREPARED",
	"REQUIREMENTS",
] as const;

/** One exact copy: the bot sends it only while Steam still calls it `name`. */
export const botPayoutItemSchema = z.object({
	assetId: z.string(),
	/** Steam's market_hash_name, as the bot reported it. */
	name: z.string(),
});
export type BotPayoutItem = z.infer<typeof botPayoutItemSchema>;

/** The most items one stock report may hold (a full TF2 backpack is smaller). */
export const MAX_BOT_STOCK = 5000;

/** Every item the bot can offer now. No report while Steam does not answer. */
export const botStockReportSchema = z.object({
	items: z
		.array(
			z.object({
				assetId: z.string().regex(/^\d{1,20}$/, "Not an asset id"),
				name: z.string().trim().min(1).max(200),
			})
		)
		.max(MAX_BOT_STOCK),
});
export type BotStockReport = z.infer<typeof botStockReportSchema>;

/**
 * What the bot must send, to this account, nothing else: this much Refined
 * Metal, or, with `items`, exactly those copies (then `refined` is 0).
 */
export const botPayoutOrderSchema = z.object({
	items: z.array(botPayoutItemSchema).optional(),
	/** Text of the Steam offer; also how the bot finds it again after a crash. */
	message: z.string(),
	orderId: z.string(),
	refined: z.number().int().min(0),
	/** When the player ordered it: no offer for it can be older. */
	since: z.iso.datetime(),
	steamId: z.string(),
	/** The access token of the player's trade link. */
	token: z.string(),
});
export type BotPayoutOrder = z.infer<typeof botPayoutOrderSchema>;

/** A withdrawal the bot still has to finish. */
export const botPayoutOpenSchema = botPayoutOrderSchema.extend({
	/** The player accepted, and Steam has not finished the trade. */
	accepted: z.boolean(),
	active: z.boolean(),
	claimedAt: z.iso.datetime().nullable(),
	state: z.enum(["sending", "sent"]),
	tradeOfferId: z.string().nullable(),
});
export type BotPayoutOpen = z.infer<typeof botPayoutOpenSchema>;

/** A withdrawal that was delivered: the bot looks again whether Steam took it back. */
export const botPayoutDeliveredSchema = z.object({
	orderId: z.string(),
	tradeOfferId: z.string(),
});
export type BotPayoutDelivered = z.infer<typeof botPayoutDeliveredSchema>;

/** An offer that must not stay open: it is not the one its withdrawal is paid with. */
export const botPayoutLeftoverSchema = botPayoutOrderSchema
	.pick({
		items: true,
		message: true,
		orderId: true,
		refined: true,
		steamId: true,
	})
	.extend({ tradeOfferId: z.string() });
export type BotPayoutLeftover = z.infer<typeof botPayoutLeftoverSchema>;

/** Gems of a metal order that staff confirmed by hand: only its Steam trade shows whether the metal stayed. */
export const botMetalTradeSchema = z.object({
	confirmedAt: z.iso.datetime(),
	gems: z.number().int(),
	/** What somebody saw on Steam about it, or null: nobody has looked yet. */
	lookup: z
		.object({
			at: z.iso.datetime(),
			/** The admin who wrote it down. */
			byName: z.string(),
			note: z.string(),
		})
		.nullable(),
	/** From here on Steam can no longer take the trade back. */
	lookupFrom: z.iso.datetime(),
	/** The metal order. */
	orderId: z.string(),
	refined: z.number(),
});
export type BotMetalTrade = z.infer<typeof botMetalTradeSchema>;

/** A withdrawal in the staff list, with what the bot did for it. */
export const botPayoutRowSchema = z.object({
	approvedAt: z.iso.datetime().nullable(),
	/** The player has an active ban. */
	banned: z.boolean(),
	/** The bot may still take it (while it sends), handed over by this viewer. */
	canApprove: z.boolean(),
	date: z.iso.datetime(),
	id: z.string(),
	/** The picked TF2 items; empty for a metal withdrawal. */
	items: z.array(exchangeOrderItemSchema),
	/** Metal trades from before this order that staff confirmed by hand (open orders only). */
	metalTrades: z.array(botMetalTradeSchema),
	/** Withdrawal requirements not met or not checked now (open orders only). */
	missing: z.array(withdrawalRequirementSchema),
	name: z.string(),
	/** The player accepted then, and a day later Steam still shows no end of the trade. */
	noEndSince: z.iso.datetime().nullable(),
	/** Every Steam offer known for it. */
	offerIds: z.array(z.string()),
	/** What the player still owes from payments that were taken back. */
	owed: z.object({
		/** Cents. */
		credits: z.number().int(),
		gems: z.number().int(),
	}),
	reason: z.string().nullable(),
	/** What it is worth in refined: whole for metal, with a part for items. */
	refined: z.number(),
	/** null = not handed to the bot (staff deliver it by hand). */
	state: z.enum(BOT_PAYOUT_STATES).nullable(),
	/** Staff must look at the bot's offers on Steam before they close it. */
	steamCheck: z.boolean(),
	/** When Steam last answered about bans of the account (open orders only). */
	steamCheckedAt: z.iso.datetime().nullable(),
	steamId: z.string(),
	/** The bot keeps asking about it, and Steam has not answered since then. */
	steamWaitSince: z.iso.datetime().nullable(),
	tradeOfferId: z.string().nullable(),
	userId: z.string(),
});
export type BotPayoutRow = z.infer<typeof botPayoutRowSchema>;

export const botPayoutListSchema = z.object({
	/** The bot may send: switched on and past the start date. */
	enabled: z.boolean(),
	items: z.array(botPayoutRowSchema),
	maxRefined: z.number().int(),
	/** Never before this moment, whatever the switch says. */
	notBefore: z.iso.datetime(),
});
export type BotPayoutList = z.infer<typeof botPayoutListSchema>;

/* ------------------- trade offers the bot sends for orders ------------------ */

/** Where the bot's own trade offer for an order is. */
export const BOT_ORDER_OFFER_STATES = [
	"wanted", // the bot has not taken it yet
	"sending", // the bot took it: an offer may already exist on Steam
	"sent", // the player can accept it
	"cancelling", // the order needs it no more: the bot takes it back
	"closed", // it is gone, or it paid the order
	"failed", // the bot could not make one: the player sends the items with the code
	"extra", // accepted although the order was already paid: staff look at it
] as const;
export type BotOrderOfferState = (typeof BOT_ORDER_OFFER_STATES)[number];

/** What the player sees of it. */
export const botOrderOfferSchema = z.object({
	/** `reason` in words for the player. */
	message: z.string().nullable(),
	reason: z.string().nullable(),
	sentAt: z.iso.datetime().nullable(),
	state: z.enum(BOT_ORDER_OFFER_STATES),
	tradeOfferId: z.string().nullable(),
});
export type BotOrderOffer = z.infer<typeof botOrderOfferSchema>;

/** The player's own backpack, as far as an order needs it. */
export const botBackpackSchema = z.object({
	/** Tradable keys in it. */
	keys: z.number().int(),
	/** Tradable Refined Metal in it. */
	refined: z.number().int(),
	/** unknown = Steam did not answer, which never stops an order. */
	status: z.enum(["ok", "private", "unknown"]),
});
export type BotBackpack = z.infer<typeof botBackpackSchema>;

/**
 * What the bot must ask this account for, nothing else. There is no field for
 * an item of ours: an offer for an order never gives one.
 */
export const botOrderOfferJobSchema = z.object({
	count: z.number().int().positive(),
	/** No new offer after this moment. */
	expiresAt: z.iso.datetime(),
	give: z.enum(BOT_ITEMS),
	/** Text of the Steam offer; also how the bot finds it again after a crash. */
	message: z.string(),
	orderId: z.string(),
	/** When the player ordered: no offer for it can be older. */
	since: z.iso.datetime(),
	steamId: z.string(),
	/** The access token of the player's trade link. */
	token: z.string(),
});
export type BotOrderOfferJob = z.infer<typeof botOrderOfferJobSchema>;

/** An order whose offer the bot still has to finish. */
export const botOrderOfferOpenSchema = botOrderOfferJobSchema
	.omit({ token: true })
	.extend({
		/** The order needs it no more: take it back. */
		cancel: z.boolean(),
		claimedAt: z.iso.datetime(),
		state: z.enum(["sending", "sent"]),
		tradeOfferId: z.string().nullable(),
	});
export type BotOrderOfferOpen = z.infer<typeof botOrderOfferOpenSchema>;
