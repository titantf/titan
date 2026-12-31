// The tax on player trades (#147): the percent an offer carries, and the
// setting staff edit on /admin/commerce/trade-tax.
import { z } from "zod";

import { TRADE_TAX_MAX } from "./trade-tax-limits";

/** Whole percent of the credits and gems in a trade. */
export const tradeTaxPercentSchema = z.number().int().min(0).max(TRADE_TAX_MAX);

/** PUT /api/admin/trade-tax. 0 switches the tax off. */
export const tradeTaxInputSchema = z.object({
	percent: tradeTaxPercentSchema,
	reason: z.string().trim().min(3).max(500),
});
export type TradeTaxInput = z.infer<typeof tradeTaxInputSchema>;

/** The setting as staff see it. `updatedAt` is null until it is saved once. */
export const tradeTaxSettingsSchema = z.object({
	percent: tradeTaxPercentSchema,
	updatedAt: z.string().nullable(),
});
export type TradeTaxSettings = z.infer<typeof tradeTaxSettingsSchema>;

/**
 * POST /api/market/trades/:id/accept. The percent the player saw on the offer;
 * nothing means they saw no tax. `looks` is the one of the offer they saw;
 * without it (an older app) it is the offer as they last got it.
 */
export const acceptOfferSchema = z.object({
	looks: z.record(z.string().max(24), z.string().max(60)).optional(),
	taxPercent: tradeTaxPercentSchema.optional(),
});
export type AcceptOfferBody = z.infer<typeof acceptOfferSchema>;
