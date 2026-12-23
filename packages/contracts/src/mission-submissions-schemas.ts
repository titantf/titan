// Zod shapes of the mission submission routes (titantf/titan#1490): the server
// validates and documents with them. The types, limits and paths are in
// ./mission-submissions, which client code can import without zod.
import { z } from "zod";

import {
	MISSION_APPROVE_TARGETS_MAX,
	MISSION_ENTRY_LIMITS,
	MISSION_REASON_MAX,
	MISSION_REASON_MIN,
	MISSION_SUBMISSION_RESULTS,
	type MissionApproveBody,
	type MissionEntry,
	type MissionPoolDecision,
	type MissionReasonBody,
	type MissionSubmission,
	type MissionSubmissionDetail,
	type MissionSubmissionPage,
	type MissionSubmissionRow,
	type MissionSubmissionState,
	type MissionSubmitBody,
	type MissionTestBody,
} from "./mission-submissions";
import { MISSION_TIERS } from "./staff-map-pools";
import { MISSION_WARNING_KINDS } from "./staff-mission-pools";

const iso = z.string().describe("ISO 8601 time (UTC)");
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");
const version = z.number().int().min(1);

const resultSchema = z.enum(MISSION_SUBMISSION_RESULTS);
const tierSchema = z.enum(MISSION_TIERS);

const checksSchema = z.array(
	z.object({ level: z.enum(["error", "warning"]), message: z.string() })
);

export const missionSubmissionSchema = z.object({
	allowCopy: z.boolean(),
	approvedVersion: z.number().int().nullable(),
	checks: checksSchema,
	decidedAt: iso.nullable(),
	id: z.string(),
	map: z.string(),
	missionName: z.string(),
	name: z.string(),
	needsRafmod: z.boolean(),
	reason: z.string().nullable(),
	result: resultSchema,
	submittedAt: iso,
	thumbnail: z.string(),
	tier: tierSchema,
	title: z.string(),
	version: z.number().int(),
	waves: z.number().int(),
}) satisfies z.ZodType<MissionSubmission>;

const entrySchema = z.object({
	allowCopy: z.boolean(),
	description: z.string(),
	screenshots: z.array(
		z.object({ description: z.string(), title: z.string(), url: z.string() })
	),
	tags: z.array(z.string()),
	thumbnail: z.string(),
	tier: tierSchema,
	title: z.string(),
}) satisfies z.ZodType<MissionEntry>;

export const missionSubmissionStateSchema = z.object({
	checks: checksSchema,
	entry: entrySchema.nullable(),
	submission: missionSubmissionSchema.nullable(),
}) satisfies z.ZodType<MissionSubmissionState>;

const personSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string(),
});

export const missionSubmissionRowSchema = missionSubmissionSchema.extend({
	decidedBy: personSchema.nullable(),
	maker: personSchema,
	slug: z.string(),
	tests: z.array(z.object({ at: iso, serverId: z.string() })),
}) satisfies z.ZodType<MissionSubmissionRow>;

export const missionSubmissionPageSchema = z.object({
	items: z.array(missionSubmissionRowSchema),
	nextCursor: z.string().nullable(),
	pending: z.number().int(),
}) satisfies z.ZodType<MissionSubmissionPage>;

export const missionSubmissionDetailSchema = missionSubmissionRowSchema.extend({
	mapKnown: z.boolean(),
	popfile: z.string(),
	servers: z.array(
		z.object({
			hasMap: z.boolean().nullable(),
			id: z.string(),
			name: z.string(),
			warnings: z.array(
				z.object({
					kind: z.enum(MISSION_WARNING_KINDS),
					map: z.string(),
					text: z.string(),
				})
			),
		})
	),
	waveList: z.array(
		z.object({ credits: z.number(), robots: z.number(), tanks: z.number() })
	),
}) satisfies z.ZodType<MissionSubmissionDetail>;

const targetSchema = z.discriminatedUnion("scope", [
	z.object({ scope: z.literal("global") }),
	z.object({ scope: z.literal("server"), serverId: objectId }),
	z.object({ scope: z.literal("template"), templateId: objectId }),
]);

export const missionPoolDecisionSchema = z.object({
	added: z.array(targetSchema),
	alreadyThere: z.array(targetSchema),
	submission: missionSubmissionDetailSchema,
}) satisfies z.ZodType<MissionPoolDecision>;

export const missionSubmissionsQuerySchema = z
	.object({
		cursor: z
			.string()
			.max(64)
			.regex(/^[0-9a-z]+_[0-9a-f]{24}$/)
			.optional(),
		map: z.string().trim().max(64).optional(),
		result: resultSchema.default("pending"),
		/** One player's submissions. */
		userId: objectId.optional(),
	})
	.strict();
export type MissionSubmissionsQuery = z.infer<
	typeof missionSubmissionsQuerySchema
>;

const LIMITS = MISSION_ENTRY_LIMITS;
/** Only http(s), so no page ever links to a script. */
const webAddress = z.url({ protocol: /^https?$/ }).max(LIMITS.url);

/** The server cleans the texts (control characters) before it stores them. */
export const missionSubmitBodySchema = z
	.object({
		allowCopy: z.boolean(),
		description: z.string().max(LIMITS.description).default(""),
		note: z.string().max(LIMITS.note).optional(),
		screenshots: z
			.array(
				z.object({
					description: z.string().max(LIMITS.screenshotDescription).default(""),
					title: z.string().max(LIMITS.screenshotTitle).default(""),
					url: webAddress,
				})
			)
			.max(LIMITS.screenshots)
			.default([]),
		tags: z.array(z.string().max(LIMITS.tag)).max(LIMITS.tags).default([]),
		thumbnail: z.union([z.literal(""), webAddress]).default(""),
		tier: tierSchema,
		title: z.string().trim().min(1, "Give it a title").max(LIMITS.title),
	})
	.strict() satisfies z.ZodType<MissionSubmitBody>;

export const missionApproveBodySchema = z
	.object({
		targets: z
			.array(targetSchema)
			.min(1, "Pick where the mission plays")
			.max(MISSION_APPROVE_TARGETS_MAX),
		tier: tierSchema,
		version,
	})
	.strict() satisfies z.ZodType<MissionApproveBody>;

export const missionTestBodySchema = z
	.object({
		serverId: objectId,
		tier: tierSchema.optional(),
		version,
	})
	.strict() satisfies z.ZodType<MissionTestBody>;

export const missionReasonBodySchema = z
	.object({
		reason: z
			.string()
			.trim()
			.min(MISSION_REASON_MIN, "Tell the maker why in a few words")
			.max(MISSION_REASON_MAX),
		version,
	})
	.strict() satisfies z.ZodType<MissionReasonBody>;
