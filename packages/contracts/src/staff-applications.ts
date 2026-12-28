// Staff applications and player support (/api/support/applications/*,
// /api/support/candidates/*). Server: apps/server/src/services/support/
// submissions/{applications,candidates}.ts. Shared by web and native.
import { z } from "zod";
import { STAFF_POSITIONS } from "./staff-positions";

// Without zod, for client bundles: ./staff-positions.
export {
	applicationCategory,
	CANDIDATE_POSITIONS,
	CONCERN_MAX,
	isCandidatePosition,
	isStaffPosition,
	PITCH_MAX,
	STAFF_POSITION_TITLES,
	STAFF_POSITIONS,
	type StaffPosition,
	SUPPORT_NOTE_MAX,
	SUPPORT_RULES,
} from "./staff-positions";

export const staffPositionSchema = z.enum(STAFF_POSITIONS);

const iso = z.string();

export const candidatePersonSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	level: z.number(),
	name: z.string(),
	nameColor: z.string(),
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths: z.number().int().min(1).optional(),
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
