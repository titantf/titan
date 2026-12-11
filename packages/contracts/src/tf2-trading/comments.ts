// Comments under a trade post, as on TF2 Outpost's trade page: who said what
// and when, with the poster's own answers marked. Plain text only.

import { z } from "zod";

import { objectIdSchema } from "../tf2-shared/ids";
import { traderSchema, tradeTextSchema } from "./posts";
import { cursorPageSchema, cursorShape, searchParamsSchema } from "./query";

export const MAX_COMMENT_LENGTH = 500;
/** Visible comments one post may carry; past it the thread takes no more. */
export const MAX_POST_COMMENTS = 500;

/** A comment's text: plain, length-limited, held to the offer rule. */
export const commentBodySchema = tradeTextSchema(MAX_COMMENT_LENGTH, 1);

/** A new comment, or an edit of one's own. */
export const commentInputSchema = z.strictObject({ body: commentBodySchema });
export type CommentInput = z.infer<typeof commentInputSchema>;

/**
 * One comment. `body`, `by`, `byOwner`, `id` and `when` are the fields of the
 * Outpost screen's TradeComment; the rest add what a live thread needs.
 */
export const tradeCommentSchema = z.object({
	/** The commenter's public face; `by` is its name. */
	author: traderSchema,
	body: z.string(),
	/** The commenter's display name. */
	by: z.string(),
	/** The trade's own poster answering, marked as on TF2 Outpost. */
	byOwner: z.boolean(),
	/** When the author last edited the text; null when never. */
	editedAt: z.iso.datetime().nullable(),
	/** Only moderators see hidden comments, together with the reason. */
	hidden: z.boolean(),
	hiddenReason: z.string().nullable(),
	id: objectIdSchema,
	postId: objectIdSchema,
	/** When it was written, ISO; the screen words it ("2 min ago"). */
	when: z.iso.datetime(),
});
export type TradeComment = z.infer<typeof tradeCommentSchema>;

/** A post's comments, oldest first. */
export const commentListSchema = searchParamsSchema({ ...cursorShape });
export type CommentList = z.infer<typeof commentListSchema>;

export const commentPageSchema = cursorPageSchema(tradeCommentSchema);
export type CommentPage = z.infer<typeof commentPageSchema>;

/** The answer to deleting one's own comment. */
export const commentDeletedSchema = z.object({
	deleted: z.literal(true),
	id: objectIdSchema,
});
export type CommentDeleted = z.infer<typeof commentDeletedSchema>;
