// Zod shapes of the page background routes (`/api/page-background`): the
// server validates and documents with them, the route tests parse with them.
// The paths, limits and error codes are in ./page-background (import-free,
// for the site).

import { z } from "zod";
import type {
	PageBackgroundRemoved,
	PageBackgroundSaved,
} from "./page-background";
import { PAGE_BACKGROUND_FIELD } from "./page-background";

/** PUT body (multipart): the one picture field and nothing the server reads besides. */
export const pageBackgroundUploadFormSchema = z.object({
	[PAGE_BACKGROUND_FIELD]: z.instanceof(File, {
		message: `Send the picture as the file field "${PAGE_BACKGROUND_FIELD}"`,
	}),
});

export const pageBackgroundSavedSchema: z.ZodType<PageBackgroundSaved> =
	z.object({
		bytes: z.number().int().positive(),
		height: z.number().int().positive(),
		width: z.number().int().positive(),
	});

export const pageBackgroundRemovedSchema: z.ZodType<PageBackgroundRemoved> =
	z.object({ removed: z.boolean() });
