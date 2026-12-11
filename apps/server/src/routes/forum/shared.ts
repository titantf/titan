// Input helpers shared by the forum routers (../forum.ts, ./categories.ts).
import { z } from "zod";

import { cleanText } from "../../lib/sanitize";

export const PUBLIC_ID_RE = /^(?:[a-f0-9]{24}|\d{1,10})$/iu;

/** Thread / comment / category path param: ObjectId or legacy numeric id. */
export const idParam = z.object({
	id: z.string().regex(PUBLIC_ID_RE, "Invalid id"),
});

/** Free text, cleaned and cut to `max` characters. */
export const text = (max: number) =>
	z
		.string()
		.max(max * 2)
		.transform((s) => cleanText(s, max));
