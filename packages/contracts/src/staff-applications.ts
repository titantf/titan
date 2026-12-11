// Staff applications and player support (/api/support/applications/*,
// /api/support/candidates/*). Server: apps/server/src/services/support/
// submissions/{applications,candidates}.ts. Shared by web and native.
import { z } from "zod";

/**
 * Positions a player can apply for. Admin is open to current moderators only;
 * Hero (legacy apply.php) is a community title, not a staff role, open to any
 * player who is not staff.
 */
export const STAFF_POSITIONS = ["moderator", "admin", "hero"] as const;
export type StaffPosition = (typeof STAFF_POSITIONS)[number];
export const staffPositionSchema = z.enum(STAFF_POSITIONS);

/** Display name of each position (ticket category "<title> Application"). */
export const STAFF_POSITION_TITLES: Record<StaffPosition, string> = {
	admin: "Admin",
	hero: "Hero",
	moderator: "Moderator",
};

export const isStaffPosition = (
	p: string | null | undefined
): p is StaffPosition => STAFF_POSITIONS.includes(p as StaffPosition);

/** Ticket category of an application for `position`. */
export const applicationCategory = (position: StaffPosition) =>
	`${STAFF_POSITION_TITLES[position]} Application`;

/** Player support rules. Staff decide; support only informs the decision. */
export const SUPPORT_RULES = {
	/** Each player may back this many open candidates at once. */
	maxActiveSupports: 3,
	/** A supporter's Titan account must be at least this old. */
	minAccountDays: 30,
	/** A supporter needs at least this much time on titan servers. */
	minHours: 10,
	/** Players can back a candidate for this many days after they apply. */
	windowDays: 14,
} as const;

export const PITCH_MAX = 600;
export const SUPPORT_NOTE_MAX = 280;
export const CONCERN_MAX = 1000;

const iso = z.string();

export const candidatePersonSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	level: z.number(),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string().nullable(),
});
export type CandidatePerson = z.infer<typeof candidatePersonSchema>;

export const candidateSummarySchema = z.object({
	/** Hours on titan servers (from the server playtime counter). */
	hours: z.number(),
	id: z.string(),
	memberSince: iso.nullable(),
	person: candidatePersonSchema,
	pitch: z.string(),
	position: staffPositionSchema,
	/** True while players can still add support. */
	supportOpen: z.boolean(),
	supportClosesAt: iso,
	supporters: z.number(),
	submittedAt: iso,
	/** The viewer's own vote on this candidate, null when none or signed out. */
	viewerVote: z.enum(["support", "concern"]).nullable(),
});
export type CandidateSummary = z.infer<typeof candidateSummarySchema>;

export const candidateBoardSchema = z.object({
	items: z.array(candidateSummarySchema),
	viewer: z
		.object({
			activeSupports: z.number(),
			canSupport: z.boolean(),
			reason: z.string().nullable(),
		})
		.nullable(),
});
export type CandidateBoard = z.infer<typeof candidateBoardSchema>;

export const candidateDetailSchema = candidateBoardSchema
	.omit({ items: true })
	.extend({
		candidate: candidateSummarySchema,
		/** Staff only: private concerns from players. Empty for everyone else. */
		concerns: z.array(
			z.object({
				createdAt: iso,
				person: candidatePersonSchema,
				reason: z.string(),
			})
		),
		/** Staff only: the application's ticket number. */
		ticketNumber: z.number().nullable(),
		supporterList: z.array(
			z.object({
				createdAt: iso,
				note: z.string(),
				person: candidatePersonSchema,
			})
		),
	});
export type CandidateDetail = z.infer<typeof candidateDetailSchema>;

export const voteResultSchema = z.object({
	supporters: z.number(),
	viewerVote: z.enum(["support", "concern"]).nullable(),
});
export type VoteResult = z.infer<typeof voteResultSchema>;

export const positionStateSchema = z.object({
	canApply: z.boolean(),
	reason: z.string().nullable(),
});

export const applicationCreatedSchema = z.object({
	candidateId: z.string().nullable(),
	number: z.number(),
});
