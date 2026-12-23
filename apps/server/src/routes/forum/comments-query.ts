// Query of GET /api/forum/threads/:id/comments.
import { FORUM_REPLY_SORTS } from "@hype/contracts/forum";
import { z } from "zod";
import {
	COMMENTS_DEFAULT_LIMIT,
	COMMENTS_MAX_LIMIT,
} from "../../services/forum/comments";

export const commentsQuery = z.object({
	cursor: z.string().max(512).optional(),
	/** A reply id: only the branch it is in ("Continue thread", #224). */
	focus: z.string().max(64).optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(COMMENTS_MAX_LIMIT)
		.default(COMMENTS_DEFAULT_LIMIT),
	/** Order of the top-level comments; the replies under one stay oldest first. */
	sort: z.enum(FORUM_REPLY_SORTS).default("oldest"),
});
