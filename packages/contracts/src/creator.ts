// Creator tag contracts: the handle schema shared by the sponsorship form, the
// sponsorship approval and the admin player page, and the response shapes the
// web renders. Rules and enums live in ./creator-limits (zod-free).

import { z } from "zod";

import {
	CREATOR_HANDLE_HINT,
	CREATOR_HANDLE_MAX,
	CREATOR_PLATFORMS,
	CREATOR_SOURCES,
	normalizeCreatorHandle,
	SPONSORSHIP_STATUSES,
} from "./creator-limits";

export * from "./creator-limits";

/** A creator handle: trimmed, leading "@" stripped, `^[A-Za-z0-9_.-]{1,128}$`. */
export const creatorHandleSchema = z
	.string()
	.max(CREATOR_HANDLE_MAX + 8)
	.transform((raw, ctx) => {
		const handle = normalizeCreatorHandle(raw);
		if (handle === null) {
			ctx.addIssue({ code: "custom", message: CREATOR_HANDLE_HINT });
			return z.NEVER;
		}
		return handle;
	});

/** PATCH /api/admin/users/:id/creator: set one or both handles. */
export const creatorTagPatchSchema = z
	.object({
		twitch: creatorHandleSchema.optional(),
		youtube: creatorHandleSchema.optional(),
	})
	.refine((v) => v.twitch !== undefined || v.youtube !== undefined, {
		message: "Give a Twitch or YouTube handle.",
	});
export type CreatorTagPatch = z.infer<typeof creatorTagPatchSchema>;

/** DELETE /api/admin/users/:id/creator/:platform */
export const creatorPlatformParamSchema = z.object({
	platform: z.enum(CREATOR_PLATFORMS),
});

/** POST /api/support/admin/tickets/:number/sponsorship/approve */
export const sponsorshipApproveSchema = z.object({
	/** The stored handle, or the staff member's correction of it. */
	youtube: creatorHandleSchema,
});

/* ------------------------------ response shapes ---------------------------- */

export const staffRefSchema = z.object({ id: z.string(), name: z.string() });
export type StaffRef = z.infer<typeof staffRefSchema>;

/** A player's creator tag (snapshot `social.creator` plus who set it). */
export const creatorTagSchema = z.object({
	/** ISO time of the last change. */
	setAt: z.string().nullable(),
	setBy: staffRefSchema.nullable(),
	/** null for tags from before titan.tf set them itself. */
	source: z.enum(CREATOR_SOURCES).nullable(),
	twitch: z.string(),
	youtube: z.string(),
});
export type CreatorTag = z.infer<typeof creatorTagSchema>;

/** GET|PATCH /api/admin/users/:id/creator, DELETE /api/admin/users/:id/creator/:platform */
export const adminCreatorTagSchema = z.object({
	/** null: the user has no Steam account linked, so no tag can be set. */
	steamId: z.string().nullable(),
	tag: creatorTagSchema,
});
export type AdminCreatorTag = z.infer<typeof adminCreatorTagSchema>;

/** GET /api/support/admin/tickets/:number/sponsorship (and the approve result) */
export const sponsorshipReviewSchema = z.object({
	approvedAt: z.string().nullable(),
	approvedBy: staffRefSchema.nullable(),
	createdAt: z.string().nullable(),
	/** Current creator tag of the requester (null without a Steam account). */
	current: creatorTagSchema.nullable(),
	id: z.string(),
	link: z.string(),
	status: z.enum(SPONSORSHIP_STATUSES),
	/** null: requested without a Steam account; it cannot become a tag. */
	steamId: z.string().nullable(),
	/** Handle given with the request (empty on requests from before the field). */
	youtubeHandle: z.string(),
});
export type SponsorshipReview = z.infer<typeof sponsorshipReviewSchema>;
