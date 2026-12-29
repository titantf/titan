// Request text, cleaned on the way in (control characters and stray markup
// out, lib/sanitize), as zod schemas.
import { z } from "zod";

import { cleanText } from "./sanitize";

/** Required, cleaned single-line text. */
export const line = (max: number) =>
	z
		.string()
		.transform((s) => cleanText(s, max).replace(/\s+/g, " "))
		.pipe(z.string().min(1, "Required").max(max));

/**
 * Required, cleaned multi-line text (markdown). More than `max` characters is
 * refused: cut to size, the end of a long ticket was gone without a word.
 */
export const text = (max: number) => {
	const message = `Use at most ${max.toLocaleString("en-US")} characters.`;
	return z
		.string()
		.max(max * 2, message)
		.transform((s) => cleanText(s.replace(/\r/g, ""), max * 2))
		.pipe(z.string().min(1, "Required").max(max, message));
};

/** Optional multi-line text ("" allowed). */
export const optionalText = (max: number) =>
	z
		.string()
		.max(max * 2)
		.optional()
		.transform((s) => cleanText((s ?? "").replace(/\r/g, ""), max));
