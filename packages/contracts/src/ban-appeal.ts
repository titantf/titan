// Ban appeals (titantf/titan#1474, #1629): the states an appeal goes through,
// and a player's own appeals as the ban page shows them:
// GET /api/core/bans/appeal, answered on POST /api/core/bans/appeal/replies.
// Only what the player may read: never a staff note, the staff vote, who
// voted, or the ids behind the names. The staff side is in
// ./admin-ban-appeals.ts.
import { z } from "zod";

/** Characters in an appeal: enough to say something, and the longest one. */
export const BAN_APPEAL_TEXT_MIN = 20;
export const BAN_APPEAL_TEXT_MAX = 8000;

export const BAN_APPEAL_STATUSES = [
	"new",
	"reviewing",
	"accepted",
	"shortened",
	"denied",
] as const;
export type BanAppealState = (typeof BAN_APPEAL_STATUSES)[number];

export const BAN_APPEAL_STATUS_TEXT: Record<BanAppealState, string> = {
	accepted: "Accepted",
	denied: "Denied",
	new: "New",
	reviewing: "Reviewing",
	shortened: "Shortened",
};

/** The states of an appeal that still waits for a decision. */
export const OPEN_BAN_APPEAL_STATUSES = ["new", "reviewing"] as const;

export const isOpenBanAppeal = (status: string): boolean =>
	(OPEN_BAN_APPEAL_STATUSES as readonly string[]).includes(status);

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

/** An appeal in one line, on the ban page and in the list of earlier ones. */
export const banAppealStatusSchema = z.object({
	/** ISO time. */
	createdAt: z.string(),
	number: z.number().int(),
	status: z.enum(BAN_APPEAL_STATUSES),
	statusLabel: z.string(),
});
export type BanAppealStatus = z.infer<typeof banAppealStatusSchema>;

/** The ban an appeal was sent about, as the player may read it. */
export const appealedBanSchema = z.object({
	/** ISO time; null for a permanent ban. */
	expiresAt: z.string().nullable(),
	/** ISO time. */
	issuedAt: z.string().nullable(),
	permanent: z.boolean(),
	reason: z.string(),
});
export type AppealedBan = z.infer<typeof appealedBanSchema>;

export const banAppealThreadSchema = banAppealStatusSchema.extend({
	/** The ban the appeal is about; null when it was not recorded. */
	ban: appealedBanSchema.nullable(),
	/** The ban holds and the appeal is still open. */
	canReply: z.boolean(),
	/** Oldest first; the first one is the appeal itself. */
	messages: z.array(banAppealMessageSchema),
});
export type BanAppealThread = z.infer<typeof banAppealThreadSchema>;

/** The appeal asked for (else the latest one), and the player's other ones. */
export const banAppealResponse = z.object({
	/** Null when they never sent one, or the number is not one of theirs. */
	appeal: banAppealThreadSchema.nullable(),
	/**
	 * The ban that holds now, one on some game servers only included; null
	 * without one.
	 */
	ban: appealedBanSchema.nullable(),
	/** Banned, with no appeal waiting for a decision. */
	canAppeal: z.boolean(),
	/** Their other appeals, newest first. */
	others: z.array(banAppealStatusSchema),
});
export type BanAppealResponse = z.infer<typeof banAppealResponse>;

/** `created` is false when an open appeal was already there: `number` is that one. */
export const banAppealSentResponse = z.object({
	created: z.boolean(),
	number: z.number().int(),
});

export const banAppealReplyResponse = z.object({
	number: z.number().int(),
	replyId: z.string(),
	status: z.enum(BAN_APPEAL_STATUSES),
	statusLabel: z.string(),
});
