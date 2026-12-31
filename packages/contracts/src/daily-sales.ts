/**
 * Daily shop deals: the settings, the day plans (pin or skip an item) and the
 * limits both the admin form and the API enforce. Percentages are whole
 * percent on the wire (25 = 25% off). Days are UTC calendar days,
 * `YYYY-MM-DD`.
 */
import { z } from "zod";

import { shopItemSchema } from "./commerce";
import { ITEM_QUALITIES } from "./items";

export const DAILY_SALE_LIMITS = {
	/** Items on sale per day. */
	count: { max: 24, min: 1 },
	/**
	 * Discount range; every discount is a multiple of `step`. The shop buys
	 * items back at 60%, so a deal is never more than 40% off.
	 */
	percent: { max: 40, min: 5, step: 5 },
	/** Days ahead staff can plan (pin or skip). */
	planDays: 14,
	/** Pins or skips of one day. */
	planItems: 24,
} as const;

const percentSchema = z
	.number()
	.int()
	.min(DAILY_SALE_LIMITS.percent.min)
	.max(DAILY_SALE_LIMITS.percent.max)
	.multipleOf(DAILY_SALE_LIMITS.percent.step);

const settingsFields = {
	count: z
		.number()
		.int()
		.min(DAILY_SALE_LIMITS.count.min)
		.max(DAILY_SALE_LIMITS.count.max),
	enabled: z.boolean(),
	excludedQualities: z.array(z.enum(ITEM_QUALITIES)).max(ITEM_QUALITIES.length),
	/** Shop categories; the server checks them against its category list. */
	excludedTypes: z.array(z.string().trim().min(1).max(48)).max(64),
	maxPercent: percentSchema,
	minPercent: percentSchema,
};

const rangeFits = (s: { maxPercent: number; minPercent: number }) =>
	s.minPercent <= s.maxPercent;
const RANGE_ERROR = {
	message: "The smallest discount cannot be larger than the largest",
	path: ["minPercent"],
};

export const dailySaleSettingsSchema = z
	.object(settingsFields)
	.strict()
	.refine(rangeFits, RANGE_ERROR);
export type DailySaleSettings = z.infer<typeof dailySaleSettingsSchema>;

/** PUT /api/commerce/admin/daily-sales/settings (root). */
export const dailySaleSettingsSaveSchema = z
	.object({
		...settingsFields,
		/**
		 * The settings the form started from. With them only what differs from
		 * them is saved, and a setting somebody else changed meanwhile refuses
		 * the save: 409 CHANGED_MEANWHILE (#5850).
		 */
		seen: dailySaleSettingsSchema.optional(),
	})
	.strict()
	.refine(rangeFits, RANGE_ERROR);
export type DailySaleSettingsSave = z.infer<typeof dailySaleSettingsSaveSchema>;

/** Used until staff save their own: six items a day, 15% to 40% off. */
export const DAILY_SALE_DEFAULTS: DailySaleSettings = {
	count: 6,
	enabled: true,
	excludedQualities: [],
	excludedTypes: [],
	maxPercent: 40,
	minPercent: 15,
};

/* ---------------------------------- plans --------------------------------- */

const idSchema = z.string().regex(/^[a-f0-9]{24}$/iu, "Invalid id");

export const dailySaleDayParamSchema = z.object({
	day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, "Invalid day"),
});

const planFields = {
	pins: z.array(idSchema).max(DAILY_SALE_LIMITS.planItems),
	skips: z.array(idSchema).max(DAILY_SALE_LIMITS.planItems),
};

/** PUT /api/commerce/admin/daily-sales/plans/:day. Empty lists clear the day. */
export const dailySalePlanInputSchema = z.object({
	...planFields,
	/**
	 * The plan the window started from. When somebody else changed it
	 * meanwhile the save is refused: 409 CHANGED_MEANWHILE (#6245).
	 */
	seen: z.object(planFields).optional(),
});
export type DailySalePlanInput = z.input<typeof dailySalePlanInputSchema>;

/* -------------------------------- responses ------------------------------- */

const itemRefSchema = z.object({
	id: z.string(),
	image: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
});
export type DailySaleItemRef = z.infer<typeof itemRefSchema>;

/** GET /api/commerce/shop/daily-sales. */
export const dailySalesSchema = z.object({
	/** UTC calendar day, `YYYY-MM-DD`. */
	day: z.string(),
	/** When the deals change: the start of the next UTC day. */
	endsAt: z.string(),
	/** Today's deals, the largest discount first; empty while deals are off. */
	items: z.array(shopItemSchema),
	/** The server's clock, for the time left. */
	now: z.string(),
});
export type DailySales = z.infer<typeof dailySalesSchema>;

export const dailySaleDaySchema = z.object({
	day: z.string(),
	/** The discounts were taken off again. */
	ended: z.boolean(),
	picks: z.array(
		itemRefSchema.extend({
			/** Whole percent off. */
			percent: z.number().int(),
			pinned: z.boolean(),
		})
	),
	/** 1 for the first roll of the day, +1 for every new set by staff. */
	rolls: z.number().int(),
});
export type DailySaleDay = z.infer<typeof dailySaleDaySchema>;

export const dailySalePlanSchema = z.object({
	day: z.string(),
	pins: z.array(itemRefSchema),
	skips: z.array(itemRefSchema),
});
export type DailySalePlan = z.infer<typeof dailySalePlanSchema>;

/** GET /api/commerce/admin/daily-sales (every write answers with it too). */
export const dailySalesAdminSchema = z.object({
	/** Shop categories staff can leave out. */
	categories: z.array(z.string()),
	/** Today and the 7 days before, newest first. */
	history: z.array(dailySaleDaySchema),
	/** Days from today on that have pins or skips, soonest first. */
	plans: z.array(dailySalePlanSchema),
	settings: dailySaleSettingsSchema,
	today: dailySalesSchema,
});
export type DailySalesAdmin = z.infer<typeof dailySalesAdminSchema>;

/** GET /api/commerce/admin/daily-sales/items?q= */
export const dailySaleItemSearchSchema = z.object({
	items: z.array(
		itemRefSchema.extend({
			/** Why it cannot be a deal; null = it can. */
			blocked: z.string().nullable(),
			/** Shop price (cents) without a discount; null when not sold. */
			price: z.number().int().nullable(),
		})
	),
});
export type DailySaleItemSearch = z.infer<typeof dailySaleItemSearchSchema>;
