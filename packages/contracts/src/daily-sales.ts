/**
 * Daily shop sales: the settings staff edit and the limits both the admin form
 * and the API enforce. Percentages are whole percent on the wire (25 = 25% off).
 */
import { z } from "zod";

import { ITEM_QUALITIES } from "./items";

export const DAILY_SALE_LIMITS = {
	/** Items on sale per day. */
	count: { max: 24, min: 1 },
	/** Discount range; every discount is a multiple of `step`. */
	percent: { max: 75, min: 5, step: 5 },
} as const;

const percentSchema = z
	.number()
	.int()
	.min(DAILY_SALE_LIMITS.percent.min)
	.max(DAILY_SALE_LIMITS.percent.max)
	.multipleOf(DAILY_SALE_LIMITS.percent.step);

/** PUT /api/commerce/admin/daily-sales/settings (root). */
export const dailySaleSettingsSchema = z
	.object({
		count: z
			.number()
			.int()
			.min(DAILY_SALE_LIMITS.count.min)
			.max(DAILY_SALE_LIMITS.count.max),
		enabled: z.boolean(),
		excludedQualities: z
			.array(z.enum(ITEM_QUALITIES))
			.max(ITEM_QUALITIES.length),
		/** Shop categories; the server checks them against its category list. */
		excludedTypes: z.array(z.string().trim().min(1).max(48)).max(64),
		maxPercent: percentSchema,
		minPercent: percentSchema,
	})
	.strict()
	.refine((s) => s.minPercent <= s.maxPercent, {
		message: "The smallest discount cannot be larger than the largest",
		path: ["minPercent"],
	});
export type DailySaleSettings = z.infer<typeof dailySaleSettingsSchema>;

/** Used until staff save their own: six items a day, 10% to 40% off. */
export const DAILY_SALE_DEFAULTS: DailySaleSettings = {
	count: 6,
	enabled: true,
	excludedQualities: [],
	excludedTypes: [],
	maxPercent: 40,
	minPercent: 10,
};
