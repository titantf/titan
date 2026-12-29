/**
 * Supply Store wire contracts (`/api/commerce/supply/*` and
 * `/api/commerce/admin/supply/*`), shared by the API server and the web.
 *
 * Prices are integers in the offer's currency: credits in cents, gems as
 * whole gems. Dates are ISO strings in UTC. A buy is idempotent through the
 * `Idempotency-Key` header; its body repeats the price the player confirmed,
 * so a price that staff changed in between is refused instead of charged.
 */
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import { userRefSchema } from "./commerce";
import { isoDateTimeSchema } from "./dates";
import {
	SUPPLY_CURRENCIES,
	SUPPLY_LIMIT_PERIODS,
	SUPPLY_MAX_DELIVERY_HOURS,
	SUPPLY_MAX_LINE_QUANTITY,
	SUPPLY_MAX_LINES,
	SUPPLY_MAX_PER_PLAYER,
	SUPPLY_MAX_PRICE,
	SUPPLY_MAX_STOCK,
	SUPPLY_MIN_DELIVERY_HOURS,
	SUPPLY_OFFER_STATES,
	SUPPLY_ORDER_STATUSES,
	SUPPLY_PITCH_MAX,
	SUPPLY_ROTATIONS,
	SUPPLY_TITLE_MAX,
} from "./supply-limits";

export * from "./supply-limits";

const idSchema = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");
const priceSchema = z.number().int().min(1).max(SUPPLY_MAX_PRICE);

/* -------------------------------- responses ------------------------------- */

export const supplyItemLineSchema = z.object({
	id: z.string(),
	image: z.string(),
	/** On an offer's items that have one: tells an MvM only item (item-modes). */
	legacyId: z.number().int().optional(),
	name: z.string(),
	quality: z.string(),
	quantity: z.number().int(),
	type: z.string(),
});
export type SupplyItemLine = z.infer<typeof supplyItemLineSchema>;

export const supplyOfferSchema = z.object({
	/**
	 * Orders of this offer the viewer holds (queued or arrived); with
	 * `limitPeriod` "day", the orders of today (UTC). 0 signed out.
	 */
	bought: z.number().int(),
	/** Usual price struck through on the card (daily deals); null = none. */
	compareAtPrice: z.number().int().nullable(),
	currency: z.enum(SUPPLY_CURRENCIES),
	/** Hours from the order to the delivery: 24 (1 day) or more. */
	deliveryHours: z.number().int(),
	endsAt: z.string().nullable(),
	/** Only obtainable here. */
	exclusive: z.boolean(),
	id: z.string(),
	items: z.array(supplyItemLineSchema),
	/** "offer": `perPlayerLimit` for the whole sale; "day": per UTC day. */
	limitPeriod: z.enum(SUPPLY_LIMIT_PERIODS),
	perPlayerLimit: z.number().int().nullable(),
	pitch: z.string(),
	/** Holds an item only Titan+ players can buy; left out when it does not. */
	plusOnly: z.boolean().optional(),
	price: z.number().int(),
	/** Put up by the daily rotation (drop or deal shelf); null = by staff. */
	rotation: z.enum(SUPPLY_ROTATIONS).nullable(),
	soldOutAt: z.string().nullable(),
	sort: z.number().int(),
	startsAt: z.string(),
	state: z.enum(SUPPLY_OFFER_STATES),
	/** null = unlimited. */
	stock: z
		.object({ remaining: z.number().int(), total: z.number().int() })
		.nullable(),
	title: z.string(),
});
export type SupplyOffer = z.infer<typeof supplyOfferSchema>;

export const supplyPlayerSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string(),
});
export type SupplyPlayer = z.infer<typeof supplyPlayerSchema>;

export const supplyOrderSchema = z.object({
	/** The buyer may still cancel it for a full refund. */
	cancellable: z.boolean(),
	/** When it was cancelled, refunded or marked failed. */
	closedAt: z.string().nullable(),
	currency: z.enum(SUPPLY_CURRENCIES),
	deliverAt: z.string(),
	deliveredAt: z.string().nullable(),
	/**
	 * The copies that arrived and that the buyer still has (#2058). Empty until
	 * it arrived, and for a gift: those belong to somebody else.
	 */
	got: z.array(z.object({ copyId: z.string(), itemId: z.string() })),
	id: z.string(),
	items: z.array(supplyItemLineSchema),
	offerId: z.string(),
	orderedAt: z.string(),
	/** What was charged, in `currency` units (credits: cents). */
	price: z.number().int(),
	/** The player it is delivered to when it is a gift; null = the buyer. */
	recipient: supplyPlayerSchema.nullable(),
	status: z.enum(SUPPLY_ORDER_STATUSES),
	title: z.string(),
});
export type SupplyOrder = z.infer<typeof supplyOrderSchema>;

/** GET /api/commerce/supply */
export const supplyPageSchema = z.object({
	/** Server clock, so countdowns do not depend on the browser's. */
	now: z.string(),
	offers: z.array(supplyOfferSchema),
	/**
	 * The daily rotation (00:00 UTC): which shelves are on and when the next
	 * one opens. Today's picks are the offers with a `rotation`. null = both
	 * shelves are off.
	 */
	rotation: z
		.object({
			/** The daily deals shelf is on. */
			deals: z.boolean(),
			/** The daily drop shelf is on. */
			drop: z.boolean(),
			/** The next rotation (next 00:00 UTC). */
			nextAt: z.string(),
		})
		.nullable(),
	/** The viewer's orders on the way; null when signed out. */
	waiting: z
		.object({
			count: z.number().int(),
			nextDeliverAt: z.string().nullable(),
		})
		.nullable(),
});
export type SupplyPage = z.infer<typeof supplyPageSchema>;

/** GET /api/commerce/supply/orders */
export const supplyOrdersSchema = z.object({
	items: z.array(supplyOrderSchema),
	nextCursor: z.string().nullable(),
	now: z.string(),
});
export type SupplyOrders = z.infer<typeof supplyOrdersSchema>;

/** POST /api/commerce/supply/offers/:id/buy */
export const supplyBuyResultSchema = z.object({
	order: supplyOrderSchema,
	/** True when this request was already processed (nothing charged again). */
	replayed: z.boolean(),
});
export type SupplyBuyResult = z.infer<typeof supplyBuyResultSchema>;

/** POST /api/commerce/supply/orders/:id/cancel */
export const supplyCancelResultSchema = z.object({
	order: supplyOrderSchema,
	/** Returned to the buyer by this call, in the order's currency (0 on a repeat). */
	refunded: z.number().int(),
});
export type SupplyCancelResult = z.infer<typeof supplyCancelResultSchema>;

/* ---------------------------------- staff --------------------------------- */

export const supplyAdminOfferSchema = supplyOfferSchema.extend({
	createdAt: z.string(),
	/** Orders that hold a unit (queued, arrived or failed). */
	sold: z.number().int(),
	/** Holds gift cards, Titan+ passes or EXP packs: only root may change it. */
	valueItems: z.boolean(),
});
export type SupplyAdminOffer = z.infer<typeof supplyAdminOfferSchema>;

export const supplyAdminOrderSchema = supplyOrderSchema.extend({
	buyer: supplyPlayerSchema,
	handledAt: z.string().nullable(),
	/** Staff reason of the last staff action; "" when none. */
	reason: z.string(),
});
export type SupplyAdminOrder = z.infer<typeof supplyAdminOrderSchema>;

const pageOf = <T extends z.ZodType>(item: T) =>
	z.object({
		items: z.array(item),
		limit: z.number().int(),
		page: z.number().int(),
		pages: z.number().int(),
		total: z.number().int(),
	});
export const supplyAdminOffersSchema = pageOf(supplyAdminOfferSchema);
export const supplyAdminOrdersSchema = pageOf(supplyAdminOrderSchema);

export const supplyItemSearchSchema = z.object({
	items: z.array(supplyItemLineSchema.omit({ quantity: true })),
});
export type SupplyItemSearch = z.infer<typeof supplyItemSearchSchema>;

/* -------------------------------- requests -------------------------------- */

export const supplyBuyRequestSchema = z.object({
	/** The currency and price shown in the confirmation. */
	currency: z.enum(SUPPLY_CURRENCIES),
	/** An order for another player: keep the gift off the drops feed (#1061). */
	offFeed: z.boolean().optional(),
	price: priceSchema,
	/** Send it to this player instead; omit to order for yourself. */
	recipientId: userRefSchema.nullish(),
});
export type SupplyBuyRequest = z.infer<typeof supplyBuyRequestSchema>;

const offerText = {
	pitch: z.string().trim().max(SUPPLY_PITCH_MAX),
	title: z.string().trim().min(2).max(SUPPLY_TITLE_MAX),
};
const offerTerms = {
	deliveryHours: z
		.number()
		.int()
		.min(SUPPLY_MIN_DELIVERY_HOURS)
		.max(SUPPLY_MAX_DELIVERY_HOURS),
	/** null = no end. */
	endsAt: isoDateTimeSchema.nullable(),
	exclusive: z.boolean(),
	/** What `perPlayerLimit` counts: the whole sale or one UTC day. */
	limitPeriod: z.enum(SUPPLY_LIMIT_PERIODS),
	/** null = no limit. */
	perPlayerLimit: z.number().int().min(1).max(SUPPLY_MAX_PER_PLAYER).nullable(),
	price: priceSchema,
	sort: z.number().int().min(-1000).max(1000),
};

/** POST /api/commerce/admin/supply/offers */
export const supplyOfferCreateSchema = z.object({
	...offerText,
	...offerTerms,
	currency: z.enum(SUPPLY_CURRENCIES),
	/** Omit = "offer" (the limit counts the whole sale). */
	limitPeriod: z.enum(SUPPLY_LIMIT_PERIODS).default("offer"),
	items: z
		.array(
			z.object({
				itemId: idSchema,
				quantity: z.number().int().min(1).max(SUPPLY_MAX_LINE_QUANTITY),
			})
		)
		.min(1)
		.max(SUPPLY_MAX_LINES),
	/** Omit or null = on sale at once. */
	startsAt: isoDateTimeSchema.nullish(),
	/** null = unlimited. */
	stockTotal: z.number().int().min(1).max(SUPPLY_MAX_STOCK).nullable(),
});
export type SupplyOfferCreateInput = z.input<typeof supplyOfferCreateSchema>;

/**
 * PATCH /api/commerce/admin/supply/offers/:id. The items, the currency and
 * the stock are not editable: make a new offer, or use restock.
 */
export const supplyOfferUpdateSchema = z
	.object({ ...offerText, ...offerTerms, startsAt: isoDateTimeSchema })
	.partial()
	.refine((patch) => Object.keys(patch).length > 0, "Nothing to change");
export type SupplyOfferUpdateInput = z.input<typeof supplyOfferUpdateSchema>;

/** POST /api/commerce/admin/supply/offers/:id/restock */
export const supplyRestockSchema = staffReasonSchema.extend({
	amount: z.number().int().min(1).max(SUPPLY_MAX_STOCK),
});
export type SupplyRestockInput = z.input<typeof supplyRestockSchema>;

export const SUPPLY_ORDER_ACTIONS = ["deliver", "fail", "refund"] as const;
export type SupplyOrderAction = (typeof SUPPLY_ORDER_ACTIONS)[number];

export const supplyAdminActionResultSchema = z.object({
	order: supplyAdminOrderSchema,
	/** Returned to the buyer by this call, in the order's currency. */
	refunded: z.number().int(),
});
export type SupplyAdminActionResult = z.infer<
	typeof supplyAdminActionResultSchema
>;
