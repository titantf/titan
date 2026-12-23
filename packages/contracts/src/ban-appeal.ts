// A player's own ban appeal as the ban page shows it (titantf/titan#1474):
// GET /api/core/bans/appeal, answered on POST /api/core/bans/appeal/replies.
// Only what the player may read: never a staff note, the staff vote, who
// voted, or the ids behind the names.
import { z } from "zod";

/** One message of the conversation: the appeal itself, or a reply to it. */
export const banAppealMessageSchema = z.object({
	/** Display name of the player or the staff member. */
	author: z.string(),
	/** ISO time. */
	createdAt: z.string(),
	/** Sanitized HTML. */
	html: z.string(),
	id: z.string(),
	staff: z.boolean(),
});
export type BanAppealMessage = z.infer<typeof banAppealMessageSchema>;

export const banAppealThreadSchema = z.object({
	/** The ban holds and the appeal is still open. */
	canReply: z.boolean(),
	/** ISO time. */
	createdAt: z.string(),
	/** Oldest first; the first one is the appeal itself. */
	messages: z.array(banAppealMessageSchema),
	/** The appeal's ticket number. */
	number: z.number().int(),
	status: z.number().int(),
	statusLabel: z.string(),
});
export type BanAppealThread = z.infer<typeof banAppealThreadSchema>;

/** The player's latest appeal, or null when they never sent one. */
export const banAppealResponse = z.object({
	appeal: banAppealThreadSchema.nullable(),
});
export type BanAppealResponse = z.infer<typeof banAppealResponse>;

export const banAppealReplyResponse = z.object({
	number: z.number().int(),
	replyId: z.string(),
	status: z.number().int(),
	statusLabel: z.string(),
});
