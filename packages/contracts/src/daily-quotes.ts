// Quote of the day (titantf/titan#195): one line spoken in TF2 per UTC day,
// the same on every server. It shows in the in-game Today menu and on
// /dailies. Staff keep the list in the admin panel (/admin/daily-quotes).
import { z } from "zod";

import { editVersionSchema } from "./edit-version";
import { byteLength, hasHiddenCharacter } from "./sponsor-lines";

/**
 * Longest texts in bytes: the quote shares one TF2 menu (512 bytes) with the
 * rest of the Today menu. titan-players/today_quote.sp reads the same sizes.
 */
export const DAILY_QUOTE_LIMITS = {
	/** Quotes in the list. */
	quotes: 500,
	speaker: 24,
	text: 64,
} as const;

/** What a TF2 menu reads as markup: `{red}`, `#FFD700` and `\n`. */
const MARKUP = /[{}\\]|#[0-9a-f]{6}/i;

const plainLine = (max: number) => {
	const tooLong = `Use at most ${max} characters. Accents and emoji count for more than one.`;
	return z
		.string()
		.trim()
		.min(1, "This field is required.")
		.max(max, tooLong)
		.refine((v) => byteLength(v) <= max, tooLong)
		.refine(
			(v) => !(hasHiddenCharacter(v) || MARKUP.test(v)),
			"Use one line of plain text, without colour codes."
		);
};

/** The quote as a player reads it. */
export const dailyQuoteSchema = z.object({
	speaker: z.string(),
	text: z.string(),
});
export type DailyQuote = z.infer<typeof dailyQuoteSchema>;

export const staffDailyQuoteSchema = dailyQuoteSchema.extend({
	/** Off: stays in the list, but no new day picks it. */
	enabled: z.boolean(),
	id: z.string(),
	/** The last UTC day it was the quote of (`YYYY-MM-DD`), null when never. */
	lastShownOn: z.string().nullable(),
	/** It is the quote of the current UTC day. */
	today: z.boolean(),
	/** Send it back with a change (`editVersionSchema`). */
	version: z.string().nullable(),
});
export type StaffDailyQuote = z.infer<typeof staffDailyQuoteSchema>;

export const staffDailyQuotesSchema = z.object({
	items: z.array(staffDailyQuoteSchema),
});
export type StaffDailyQuotes = z.infer<typeof staffDailyQuotesSchema>;

/** What staff send for a new quote. */
export const dailyQuoteInputSchema = z.object({
	enabled: z.boolean(),
	speaker: plainLine(DAILY_QUOTE_LIMITS.speaker),
	text: plainLine(DAILY_QUOTE_LIMITS.text),
});
export type DailyQuoteInput = z.infer<typeof dailyQuoteInputSchema>;

/** A change: only what is sent. The switch sends `enabled` and no words. */
export const dailyQuoteChangeSchema = dailyQuoteInputSchema
	.partial()
	.extend({ version: editVersionSchema })
	.refine(
		({ version: _version, ...change }) =>
			Object.values(change).some((value) => value !== undefined),
		"Send what to change."
	);
/** The JSON body (the version as ISO text). */
export type DailyQuoteChange = z.input<typeof dailyQuoteChangeSchema>;
/** The body after validation (the version as a `Date`). */
export type DailyQuoteChangeValues = z.output<typeof dailyQuoteChangeSchema>;
