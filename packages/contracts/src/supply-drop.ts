/**
 * Supply Store daily rotation: every day at 00:00 UTC the shelf fills up
 * for 24 hours.
 *
 * - Daily drop: a few rare items the shop does not sell, from a pool staff
 *   curate, with stock per rarity and 1 per player.
 * - Daily deals: off for good. The one set of daily deals is the shop's
 *   (./daily-sales), so the server reads `deals.enabled` as false whatever a
 *   saved row says. The deals that were on sale then ran to their end.
 *
 * Each pick is an ordinary Supply offer (`rotation: "drop" | "deal"`). These
 * contracts cover the settings, the drop pool and the day plans staff edit.
 *
 * Prices are credits in cents, or whole gems where a pick sells for gems
 * (`currency`). Days are UTC calendar days, `YYYY-MM-DD`.
 */
import { z } from "zod";

import {
	SUPPLY_CURRENCIES,
	SUPPLY_DELIVERY_DAYS,
	SUPPLY_MAX_PER_PLAYER,
	SUPPLY_MAX_PRICE,
	SUPPLY_ROTATIONS,
} from "./supply-limits";

export const SUPPLY_DROP_LIMITS = {
	/** Items per shelf. */
	count: { max: 8, min: 1 },
	/** Deal discounts, whole percent, in steps of `step`. */
	discount: { max: 90, min: 5, step: 5 },
	/** Markup on the Marketplace median, whole percent (100 = the median). */
	markupPercent: { max: 300, min: 100 },
	/** Days ahead staff can plan (pin or skip). */
	planDays: 14,
	/** Pins or skips of one day. */
	planItems: 8,
	/** Items in the pool. */
	pool: 500,
	/** Units of one pick. */
	stock: { max: 10_000, min: 1 },
	/** Share of the shop (priciest first) deals are picked from, percent. */
	topPercent: { max: 100, min: 1 },
	/** Relative chance of an item or a rarity; 0 = never picked. */
	weight: { max: 1000, min: 0 },
} as const;

/** Picks of the last days are not picked again. */
export const SUPPLY_DROP_NO_REPEAT_DAYS = 7;
/** Marketplace sales an item needs in the last 30 days to be priced from them. */
export const SUPPLY_DROP_MIN_SALES = 3;

/** Rarities a drop can hold (Common is not rare; Iconic and Titanium are never sold). */
export const SUPPLY_DROP_QUALITIES = [
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
	"Holy",
	"Divine",
	"Grand",
	"Sacred",
	"Exotic",
	"Corrupted",
	"Lost",
] as const;
export type SupplyDropQuality = (typeof SUPPLY_DROP_QUALITIES)[number];

/**
 * Deals of these rarities take the deals' higher-tier delivery time: the
 * same line as the drop's higher tier (Legendary and rarer).
 */
export const SUPPLY_DEAL_HIGH_TIER: readonly SupplyDropQuality[] =
	SUPPLY_DROP_QUALITIES.slice(SUPPLY_DROP_QUALITIES.indexOf("Legendary"));

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, "Invalid day");
const idSchema = z.string().regex(/^[a-f0-9]{24}$/iu, "Invalid id");
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const weightSchema = int(
	SUPPLY_DROP_LIMITS.weight.min,
	SUPPLY_DROP_LIMITS.weight.max
);
const countSchema = int(
	SUPPLY_DROP_LIMITS.count.min,
	SUPPLY_DROP_LIMITS.count.max
);
const stockSchema = int(
	SUPPLY_DROP_LIMITS.stock.min,
	SUPPLY_DROP_LIMITS.stock.max
);
const discountSchema = int(
	SUPPLY_DROP_LIMITS.discount.min,
	SUPPLY_DROP_LIMITS.discount.max
).refine((d) => d % SUPPLY_DROP_LIMITS.discount.step === 0, {
	message: `Discounts go in steps of ${SUPPLY_DROP_LIMITS.discount.step}%`,
});
const perPlayerSchema = int(1, SUPPLY_MAX_PER_PLAYER);
const daysSchema = int(SUPPLY_DELIVERY_DAYS.min, SUPPLY_DELIVERY_DAYS.max);

/** Weight, stock, lowest price, delivery time and currency of one rarity. */
export const supplyDropRaritySchema = z.object({
	/** Days from the order to the delivery. */
	deliveryDays: daysSchema,
	/** Lowest price, in credit cents: the price when the item has no market. */
	floorPrice: int(1, SUPPLY_MAX_PRICE),
	/**
	 * Lowest gem price; null = the rarity sells for credits. When set, the
	 * credit price turns into gems at the site's rate, never below this.
	 */
	gemFloor: int(1, SUPPLY_MAX_PRICE).nullable(),
	stock: stockSchema,
	weight: weightSchema,
});
export type SupplyDropRarity = z.infer<typeof supplyDropRaritySchema>;

/** The daily deals shelf (off: the shop has the daily deals). */
export const supplyDealSettingsSchema = z
	.object({
		/** Days from the order to the delivery, below the higher tier. */
		deliveryDays: daysSchema,
		enabled: z.boolean(),
		/** Days for deals of SUPPLY_DEAL_HIGH_TIER (Legendary and rarer). */
		highTierDeliveryDays: daysSchema,
		/** Highest discount, whole percent (the rarest roll). */
		maxDiscount: discountSchema,
		maxCount: countSchema,
		/** Items dearer than this (cents) are never a deal. */
		maxItemPrice: int(1, SUPPLY_MAX_PRICE),
		/** Stock of the cheapest item of the tier. */
		maxStock: stockSchema,
		/** Lowest discount, whole percent (the most common roll). */
		minDiscount: discountSchema,
		minCount: countSchema,
		/** Stock of the priciest item of the tier. */
		minStock: stockSchema,
		perPlayerLimit: perPlayerSchema,
		/** Deals come from this share of the shop, priciest first. */
		topPercent: int(
			SUPPLY_DROP_LIMITS.topPercent.min,
			SUPPLY_DROP_LIMITS.topPercent.max
		),
	})
	.strict()
	.refine((s) => s.minCount <= s.maxCount, {
		message: "The fewest deals cannot be more than the most",
		path: ["minCount"],
	})
	.refine((s) => s.minDiscount <= s.maxDiscount, {
		message: "The lowest discount cannot be above the highest",
		path: ["minDiscount"],
	})
	.refine((s) => s.minStock <= s.maxStock, {
		message: "The lowest stock cannot be above the highest",
		path: ["minStock"],
	});
export type SupplyDealSettings = z.infer<typeof supplyDealSettingsSchema>;

const dropFields = {
	deals: supplyDealSettingsSchema,
	/** The daily drop shelf is on. */
	enabled: z.boolean(),
	markupPercent: int(
		SUPPLY_DROP_LIMITS.markupPercent.min,
		SUPPLY_DROP_LIMITS.markupPercent.max
	),
	maxCount: countSchema,
	minCount: countSchema,
	/** Orders of one drop item one player may hold. */
	perPlayerLimit: perPlayerSchema,
	/** Every rarity of SUPPLY_DROP_QUALITIES. */
	rarities: z.object(
		Object.fromEntries(
			SUPPLY_DROP_QUALITIES.map((q) => [q, supplyDropRaritySchema])
		) as Record<SupplyDropQuality, typeof supplyDropRaritySchema>
	),
};

const countsFit = (s: { maxCount: number; minCount: number }) =>
	s.minCount <= s.maxCount;
const COUNTS_ERROR = {
	message: "The smallest drop cannot be larger than the largest",
	path: ["minCount"],
};

export const supplyDropSettingsSchema = z
	.object(dropFields)
	.strict()
	.refine(countsFit, COUNTS_ERROR);
export type SupplyDropSettings = z.infer<typeof supplyDropSettingsSchema>;

/** PUT /api/commerce/admin/supply/daily-drop/settings */
export const supplyDropSettingsSaveSchema = z
	.object({
		...dropFields,
		/**
		 * The settings the form started from. With them only what differs from
		 * them is saved, and a setting somebody else changed meanwhile refuses
		 * the save: 409 CHANGED_MEANWHILE (#5850).
		 */
		seen: supplyDropSettingsSchema.optional(),
	})
	.strict()
	.refine(countsFit, COUNTS_ERROR);
export type SupplyDropSettingsSave = z.infer<
	typeof supplyDropSettingsSaveSchema
>;

const rarity = (
	floorPrice: number,
	stock: number,
	weight: number,
	deliveryDays: number,
	gemFloor: number | null = null
) => ({ deliveryDays, floorPrice, gemFloor, stock, weight });

/**
 * Used until staff save their own. Drop: 2 or 3 items a day, rarer is less
 * likely and scarcer (6 units for Uncommon down to 2 for Mythic and rarer),
 * so a drop can sell out and feels rare; floors are about 1.5 times the shop
 * median of the same rarity. The deals shelf is off.
 *
 * Delivery: deals 1 day, 2 for Legendary and rarer; drops 3 days up to Epic,
 * 4 for Legendary, 5 for Mythic, 7 for the rarest. Legendary and rarer drops
 * sell for gems; the gem floors are the credit floors at 30 cents a gem.
 */
export const SUPPLY_DROP_DEFAULTS: SupplyDropSettings = {
	deals: {
		deliveryDays: 1,
		enabled: false,
		highTierDeliveryDays: 2,
		maxCount: 6,
		maxDiscount: 40,
		maxItemPrice: 99_999,
		maxStock: 100,
		minCount: 4,
		minDiscount: 15,
		minStock: 25,
		perPlayerLimit: 2,
		topPercent: 30,
	},
	enabled: true,
	markupPercent: 110,
	maxCount: 3,
	minCount: 2,
	perPlayerLimit: 1,
	rarities: {
		Corrupted: rarity(499_999, 2, 2, 7, 17_000),
		Divine: rarity(499_999, 2, 2, 7, 17_000),
		Epic: rarity(44_999, 4, 30, 3),
		Exotic: rarity(499_999, 2, 2, 7, 17_000),
		Grand: rarity(499_999, 2, 2, 7, 17_000),
		Holy: rarity(299_999, 2, 4, 7, 10_000),
		Legendary: rarity(89_999, 3, 15, 4, 3000),
		Lost: rarity(499_999, 2, 2, 7, 17_000),
		Mythic: rarity(249_999, 2, 6, 5, 8400),
		Rare: rarity(8999, 5, 45, 3),
		Sacred: rarity(499_999, 2, 2, 7, 17_000),
		Uncommon: rarity(4999, 6, 20, 3),
	},
};

/* -------------------------------- responses ------------------------------- */

const itemRefSchema = z.object({
	id: z.string(),
	image: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
});
export type SupplyDropItemRef = z.infer<typeof itemRefSchema>;

export const supplyDropPoolEntrySchema = itemRefSchema.extend({
	addedAt: z.string(),
	/** Why it cannot be picked right now; null = it can. */
	blocked: z.string().nullable(),
	/** Last day it was in a drop, or null. */
	lastDropDay: z.string().nullable(),
	/** Marketplace median of the last 30 days (cents); null = too few sales. */
	marketValue: z.number().int().nullable(),
	/** Currency of `price`: gems for rarities with a gem floor. */
	currency: z.enum(SUPPLY_CURRENCIES),
	/** What it would cost in a drop today (cents or gems); null = no price. */
	price: z.number().int().nullable(),
	/** Own weight; null = its rarity's weight. */
	weight: z.number().int().nullable(),
});
export type SupplyDropPoolEntry = z.infer<typeof supplyDropPoolEntrySchema>;

export const supplyDropPickSchema = itemRefSchema.extend({
	/** Shop price struck through (deals); null for drops. */
	compareAtPrice: z.number().int().nullable(),
	currency: z.enum(SUPPLY_CURRENCIES),
	/** Days from the order to the delivery. */
	deliveryDays: z.number().int(),
	/** Percent off the shop price (deals); null for drops. */
	discount: z.number().int().nullable(),
	kind: z.enum(SUPPLY_ROTATIONS),
	offerId: z.string(),
	price: z.number().int(),
	/** Orders holding a unit (waiting, arrived or stopped by staff). */
	sold: z.number().int(),
	stockRemaining: z.number().int(),
	stockTotal: z.number().int(),
});
export type SupplyDropPick = z.infer<typeof supplyDropPickSchema>;

export const supplyDropDaySchema = z.object({
	day: z.string(),
	endsAt: z.string(),
	picks: z.array(supplyDropPickSchema),
	startsAt: z.string(),
});
export type SupplyDropDay = z.infer<typeof supplyDropDaySchema>;

export const supplyDropPlanSchema = z.object({
	day: z.string(),
	pins: z.array(itemRefSchema),
	skips: z.array(itemRefSchema),
});
export type SupplyDropPlan = z.infer<typeof supplyDropPlanSchema>;

/** GET /api/commerce/admin/supply/daily-drop */
export const supplyDropAdminSchema = z.object({
	/** Today's rotation; null before it ran (or when nothing could be picked). */
	current: supplyDropDaySchema.nullable(),
	/** The 7 days before today, newest first (days without a rotation left out). */
	history: z.array(supplyDropDaySchema),
	/** Next 00:00 UTC. */
	nextAt: z.string(),
	now: z.string(),
	/** Days from today on that have pins or skips, soonest first. */
	plans: z.array(supplyDropPlanSchema),
	pool: z.array(supplyDropPoolEntrySchema),
	settings: supplyDropSettingsSchema,
	today: z.string(),
});
export type SupplyDropAdmin = z.infer<typeof supplyDropAdminSchema>;

/** GET /api/commerce/admin/supply/daily-drop/items?q= */
export const supplyDropItemSearchSchema = z.object({
	items: z.array(
		itemRefSchema.extend({
			/** Why it cannot join the drop pool; null = it can. */
			blocked: z.string().nullable(),
			/** Why it cannot be a daily deal; null = it can be pinned as one. */
			dealBlock: z.string().nullable(),
			inPool: z.boolean(),
			/** Shop price (cents); null when the shop does not sell it. */
			price: z.number().int().nullable(),
		})
	),
});
export type SupplyDropItemSearch = z.infer<typeof supplyDropItemSearchSchema>;

/* -------------------------------- requests -------------------------------- */

/** POST /api/commerce/admin/supply/daily-drop/pool */
export const supplyDropPoolAddSchema = z.object({
	itemIds: z.array(idSchema).min(1).max(50),
});
export type SupplyDropPoolAddInput = z.input<typeof supplyDropPoolAddSchema>;

/** PATCH /api/commerce/admin/supply/daily-drop/pool/:itemId */
export const supplyDropPoolPatchSchema = z.object({
	/** null = use the rarity's weight. */
	weight: weightSchema.nullable(),
});
export type SupplyDropPoolPatchInput = z.input<
	typeof supplyDropPoolPatchSchema
>;

const planFields = {
	pins: z.array(idSchema).max(SUPPLY_DROP_LIMITS.planItems),
	skips: z.array(idSchema).max(SUPPLY_DROP_LIMITS.planItems),
};

/**
 * PUT /api/commerce/admin/supply/daily-drop/plans/:day. Pins are items of
 * the drop pool. Empty lists clear the day.
 */
export const supplyDropPlanInputSchema = z.object({
	...planFields,
	/**
	 * The plan the window started from. When somebody else changed it
	 * meanwhile the save is refused: 409 CHANGED_MEANWHILE (#6245).
	 */
	seen: z.object(planFields).optional(),
});
export type SupplyDropPlanInput = z.input<typeof supplyDropPlanInputSchema>;

export const supplyDropDayParamSchema = z.object({ day: daySchema });
export const supplyDropItemParamSchema = z.object({ itemId: idSchema });
