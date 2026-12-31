// Who may withdraw metal (titantf/titan#1695). The server checks every
// requirement when the order is made; the Bank shows the same list first.
//
// Shared by the API (apps/server routes/commerce/exchange.ts,
// routes/admin/withdrawals.ts) and the web pages (/bank,
// /admin/commerce/withdrawals).
import { z } from "zod";

import {
	WITHDRAWAL_REQUIREMENT_KEYS,
	WITHDRAWAL_REQUIREMENT_STATES,
} from "./withdrawal-limits";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const withdrawalSettingsSchema = z.object({
	dailyMax: z.number().int().min(0).max(1000),
	dailyPerLevel: z.number().int().min(0).max(100),
	dailyPerReputation: z.number().int().min(0).max(100),
	dailyRefined: z.number().int().min(0).max(1000),
	minAccountDays: z.number().int().min(0).max(3650),
	minLevel: z.number().int().min(0).max(500),
	minPlayHours: z.number().int().min(0).max(10_000),
	minReputation: z.number().int().min(-1000).max(1000),
});
export type WithdrawalSettings = z.infer<typeof withdrawalSettingsSchema>;

/** PUT /api/admin/withdrawals/settings: only what changes. */
export const withdrawalSettingsInputSchema = withdrawalSettingsSchema
	.partial()
	.extend({ reason: z.string().trim().min(3).max(500) });
export type WithdrawalSettingsInput = z.input<
	typeof withdrawalSettingsInputSchema
>;

export const withdrawalSettingsResponse = withdrawalSettingsSchema.extend({
	updatedAt: z.string().nullable(),
});
export type WithdrawalSettingsResponse = z.infer<
	typeof withdrawalSettingsResponse
>;

export const withdrawalRequirementSchema = z.object({
	have: z.number().nullable(),
	key: z.enum(WITHDRAWAL_REQUIREMENT_KEYS),
	need: z.number().nullable(),
	state: z.enum(WITHDRAWAL_REQUIREMENT_STATES),
});
export type WithdrawalRequirement = z.infer<typeof withdrawalRequirementSchema>;

/**
 * What staff saw was not met before they delivered withdrawals anyway, for
 * each order they were shown: a later one was not part of that answer.
 */
export const seenRequirementsSchema = z
	.array(
		withdrawalRequirementSchema
			.pick({ key: true, state: true })
			.extend({ orderId: z.string().regex(OBJECT_ID, "Invalid id") })
	)
	.max(2000);
export type SeenRequirements = z.infer<typeof seenRequirementsSchema>;

/**
 * What staff looked up on Steam about metal trades that were confirmed by hand,
 * before a withdrawal those gems may have paid goes out.
 */
export const metalLookupSchema = z.object({
	/** Who looked, and what Steam showed. */
	lookupNote: z.string().trim().min(3).max(500).optional(),
	/** Staff ticked that the metal of these orders is still in the account. */
	metalStillThere: z
		.array(z.string().regex(OBJECT_ID, "Invalid id"))
		.max(500)
		.optional(),
});
export type MetalLookup = z.infer<typeof metalLookupSchema>;

/** GET /api/commerce/exchange/requirements */
export const withdrawalRequirementsResponse = z.object({
	/** Every requirement is met: the player may withdraw now. */
	allowed: z.boolean(),
	requirements: z.array(withdrawalRequirementSchema),
});
export type WithdrawalRequirementsResponse = z.infer<
	typeof withdrawalRequirementsResponse
>;
