// The zod side of ./whats-new.ts, for the server's routes and its tests.
import { z } from "zod";

import { NEWS_LIMITS, NEWS_SECTIONS } from "./whats-new";

export const newsSectionSchema = z.enum(NEWS_SECTIONS);

export const sectionNewsSchema = z.object({
	at: z.iso.datetime(),
	claim: z.boolean(),
	count: z.number().int().nonnegative(),
	id: newsSectionSchema,
	ids: z.array(z.string()).max(NEWS_LIMITS.ids),
});

export const newsSchema = z.object({
	off: z.array(newsSectionSchema),
	sections: z.array(sectionNewsSchema),
});

export const newsSeenSchema = z.strictObject({
	at: z.iso.datetime(),
	section: newsSectionSchema,
});

export const newsShownSchema = z.strictObject({
	section: newsSectionSchema,
	shown: z.boolean(),
});
