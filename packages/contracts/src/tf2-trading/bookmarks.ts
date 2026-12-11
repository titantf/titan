// Bookmarked trades, the way TF2 Outpost had them. A signed-in trader's
// bookmarks live on their account; signed out, the screen keeps them in the
// browser and hands them over with an import once the trader signs in.

import { z } from "zod";

import { objectIdSchema } from "../tf2-shared/ids";
import { classifiedSchema } from "./classified";
import { listingSchema } from "./listing";
import { postKindSchema } from "./posts";
import { cursorPageSchema, cursorShape, searchParamsSchema } from "./query";

/** Bookmarks one account may keep. */
export const MAX_BOOKMARKS = 500;

/** `PUT` with the wanted state, so a retry never flips it back. */
export const bookmarkInputSchema = z.strictObject({ bookmarked: z.boolean() });
export type BookmarkInput = z.infer<typeof bookmarkInputSchema>;

/** Browser-kept bookmarks taken over by the account; unknown ids are skipped. */
export const bookmarkImportSchema = z.strictObject({
	ids: z.array(objectIdSchema).min(1).max(MAX_BOOKMARKS),
});
export type BookmarkImport = z.infer<typeof bookmarkImportSchema>;

export const bookmarkStateSchema = z.object({
	bookmarked: z.boolean(),
	postId: objectIdSchema,
});
export type BookmarkState = z.infer<typeof bookmarkStateSchema>;

export const bookmarkImportResultSchema = z.object({
	/** Ids newly bookmarked by this import. */
	added: z.number().int(),
	/** Ids that name no post the trader can see; not kept. */
	skipped: z.number().int(),
});
export type BookmarkImportResult = z.infer<typeof bookmarkImportResultSchema>;

/**
 * One bookmark, newest first. `post` is null when the post is gone from the
 * board for this trader (a moderator hid it); the bookmark stays until removed.
 */
export const bookmarkSchema = z.object({
	bookmarkedAt: z.iso.datetime(),
	kind: postKindSchema,
	post: z.union([listingSchema, classifiedSchema]).nullable(),
	postId: objectIdSchema,
});
export type Bookmark = z.infer<typeof bookmarkSchema>;

export const bookmarkListSchema = searchParamsSchema({
	...cursorShape,
	kind: postKindSchema.optional(),
});
export type BookmarkList = z.infer<typeof bookmarkListSchema>;

export const bookmarkPageSchema = cursorPageSchema(bookmarkSchema);
export type BookmarkPage = z.infer<typeof bookmarkPageSchema>;

/**
 * Every post id the trader has bookmarked (at most MAX_BOOKMARKS), so a
 * screen can mark bookmarked trades in any list without a call per trade.
 */
export const bookmarkIdsSchema = z.object({ ids: z.array(objectIdSchema) });
export type BookmarkIds = z.infer<typeof bookmarkIdsSchema>;
