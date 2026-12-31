// Zod shapes of the art contest routes (#404). Types, limits, phases and
// error codes are in ./art-contests.
import { z } from "zod";

import {
	CONTEST_LIMITS,
	CONTEST_PHASES,
	CONTEST_TYPES,
	contestPhase,
} from "./art-contests";
import { isoDateTimeSchema } from "./dates";
import { editVersionSchema } from "./edit-version";

const iso = z.string().describe("ISO 8601 time (UTC)");
const OBJECT_ID = /^[a-f0-9]{24}$/;
const UPLOAD_ID = /^[a-f0-9]{32}$/;
/** Line breaks and other characters nobody can see. */
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/u;

const line = (max: number) =>
	z
		.string()
		.trim()
		.min(1)
		.max(max)
		.refine((v) => !HIDDEN.test(v), "Use one line of plain text");

export const contestAuthorSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	level: z.number(),
	name: z.string(),
	nameColor: z.string(),
	rebirths: z.number().optional(),
	steamId: z.string().nullable(),
});

export const contestEntrySchema = z.object({
	author: contestAuthorSchema,
	id: z.string(),
	/** The viewer's own entry. */
	mine: z.boolean(),
	picture: z.object({
		height: z.number(),
		url: z.string(),
		width: z.number(),
	}),
	submittedAt: iso,
	title: z.string(),
	/** Null until voting ends, for everyone. */
	votes: z.number().nullable(),
});
export type ContestEntry = z.infer<typeof contestEntrySchema>;

/** The entry that won the vote, once voting is over. */
export const contestWinnerSchema = z.object({
	/** When staff confirmed it and its art was put to use; null before. */
	confirmedAt: iso.nullable(),
	entry: contestEntrySchema,
	/** The shop item made from it, for an avatar frame. */
	itemId: z.string().nullable(),
});
export type ContestWinner = z.infer<typeof contestWinnerSchema>;

export const contestSchema = z.object({
	description: z.string(),
	/** Entries standing, without the removed ones. */
	entries: z.number(),
	id: z.string(),
	phase: z.enum(CONTEST_PHASES),
	submissionsStartAt: iso,
	title: z.string(),
	type: z.enum(CONTEST_TYPES),
	/** Staff send it back with a change (`editVersionSchema`). */
	version: z.string().nullable(),
	votingEndsAt: iso,
	votingStartsAt: iso,
	/** Null before voting ends, or when nobody entered. */
	winner: contestWinnerSchema.nullable(),
});
export type Contest = z.infer<typeof contestSchema>;

const pageOf = <T extends z.ZodType>(item: T) =>
	z.object({
		items: z.array(item),
		limit: z.number(),
		page: z.number(),
		pages: z.number(),
		total: z.number(),
	});

export const contestsPageSchema = pageOf(contestSchema);
export type ContestsPage = z.infer<typeof contestsPageSchema>;

export const contestEntriesPageSchema = pageOf(contestEntrySchema);
export type ContestEntriesPage = z.infer<typeof contestEntriesPageSchema>;

/** The viewer's own entry, also when staff removed it. */
export const myContestEntrySchema = z.object({
	id: z.string(),
	/** Why staff removed it; null while it stands. */
	removedReason: z.string().nullable(),
	title: z.string(),
	uploadId: z.string(),
	url: z.string(),
});
export type MyContestEntry = z.infer<typeof myContestEntrySchema>;

export const contestDetailSchema = contestSchema.extend({
	myEntry: myContestEntrySchema.nullable(),
	/** The entry the viewer voted for. */
	myVote: z.string().nullable(),
});
export type ContestDetail = z.infer<typeof contestDetailSchema>;

export const contestParamSchema = z.object({
	id: z.string().regex(OBJECT_ID, "Invalid id"),
});

export const contestPageQuerySchema = z.strictObject({
	page: z.coerce.number().int().min(1).max(1000).default(1),
});

/** PUT /:id/entry: `uploadId` is the `id` a picture upload answered. */
export const contestEntryBodySchema = z.strictObject({
	title: line(CONTEST_LIMITS.entryTitle),
	uploadId: z.string().regex(UPLOAD_ID, "Invalid picture"),
});
export type ContestEntryBody = z.input<typeof contestEntryBodySchema>;

/** The body of a vote and of a confirmation: the entry it is for. */
export const contestEntryRefSchema = z.strictObject({
	entryId: z.string().regex(OBJECT_ID, "Invalid id"),
});
export type ContestEntryRef = z.infer<typeof contestEntryRefSchema>;

export const contestVoteResultSchema = z.object({
	entryId: z.string().nullable(),
});
export type ContestVoteResult = z.infer<typeof contestVoteResultSchema>;

export const contestRemovedSchema = z.object({ removed: z.literal(true) });
export type ContestRemoved = z.infer<typeof contestRemovedSchema>;

/** What staff send: the whole contest, on create and on every change. */
export const contestInputSchema = z
	.strictObject({
		description: z.string().trim().min(1).max(CONTEST_LIMITS.description),
		submissionsStartAt: isoDateTimeSchema,
		title: line(CONTEST_LIMITS.title),
		type: z.enum(CONTEST_TYPES),
		version: editVersionSchema,
		votingEndsAt: isoDateTimeSchema,
		votingStartsAt: isoDateTimeSchema,
	})
	.refine((v) => v.votingStartsAt.getTime() > v.submissionsStartAt.getTime(), {
		message: "Voting starts after submissions open",
		path: ["votingStartsAt"],
	})
	.refine((v) => v.votingEndsAt.getTime() > v.votingStartsAt.getTime(), {
		message: "Voting ends after it starts",
		path: ["votingEndsAt"],
	})
	.refine((v) => contestPhase(v) !== "finished", {
		message: "Voting has to end in the future",
		path: ["votingEndsAt"],
	});
/** The JSON body (dates as ISO text). */
export type ContestInput = z.input<typeof contestInputSchema>;
/** The body after validation (dates as `Date`). */
export type ContestValues = z.output<typeof contestInputSchema>;
