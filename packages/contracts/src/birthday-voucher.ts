// The staff setting of the yearly birthday gift from titan.tf (#222), at
// GET and PUT /api/commerce/admin/vouchers/birthday.
import { z } from "zod";

import {
	BIRTHDAY_VOUCHER_LIMITS,
	birthdayVoucherMax,
} from "./birthday-voucher-limits";
import { VOUCHER_KINDS } from "./voucher-discount";

const ruleSchema = z.object({
	enabled: z.boolean(),
	kind: z.enum(VOUCHER_KINDS),
	validDays: z.number().int().min(1).max(BIRTHDAY_VOUCHER_LIMITS.validDays),
	/** Percent, or cents. */
	value: z.number().int().min(1),
});

/** Only what changes. `value` counts in its `kind`, so they come together. */
export const birthdayVoucherInputSchema = ruleSchema
	.partial()
	.extend({ reason: z.string().trim().min(3).max(500) })
	.refine(({ kind, value }) => (kind === undefined) === (value === undefined), {
		message: "Send the kind and the value together",
		path: ["value"],
	})
	.refine(
		({ kind, value }) => !(kind && value) || value <= birthdayVoucherMax(kind),
		{ message: "That is more than a birthday gift can be", path: ["value"] }
	);
export type BirthdayVoucherInput = z.infer<typeof birthdayVoucherInputSchema>;

/** The setting as staff see it. `updatedAt` is null until it is saved once. */
export const birthdayVoucherSettingsSchema = ruleSchema.extend({
	updatedAt: z.string().nullable(),
});
export type BirthdayVoucherSettings = z.infer<
	typeof birthdayVoucherSettingsSchema
>;
