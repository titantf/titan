// Response schemas (documentation only) for the external core surfaces in
// `/api/openapi.json`. Types for clients live in `@hype/contracts/core`.
import { AGE_BRACKETS } from "@hype/contracts/age";
import { z } from "zod";

const balances = z.object({
	credits: z.number().int().describe("Integer cents"),
	gems: z.number().int(),
	luckycoins: z.number().int(),
	tokens: z.number().int(),
});

/** The player's age answers (`@hype/contracts/age`). */
export const ageStatusSchema = z.object({
	adultConfirmedAt: z.string().nullable(),
	bracket: z.enum(AGE_BRACKETS).nullable(),
	confirmedAt: z.string().nullable(),
});

export const meResponse = z.object({
	age: ageStatusSchema,
	balances,
	level: z.number().int(),
	plus: z.boolean(),
	profile: z
		.object({
			activityStreak: z.number().int(),
			avatar: z.string(),
			createdAt: z.string().nullable(),
			daily: z.record(z.string(), z.string().nullable()),
			id: z.string(),
			legacyId: z.number().int().nullable(),
			name: z.string(),
			nameColor: z.string(),
			plusUntil: z.string().nullable(),
			score: z.number(),
			steamId: z.string(),
			username: z.string().nullable(),
		})
		.nullable(),
	seenBadges: z
		.array(z.string())
		.describe('"New" badge ids this account has opened'),
	unreadNotifications: z.number().int(),
	unviewedNotifications: z.number().int(),
	user: z.object({
		id: z.string(),
		image: z.string().nullable(),
		name: z.string(),
		role: z.string(),
		steamId: z.string().nullable(),
	}),
});

export const notificationPage = z.object({
	items: z.array(
		z.object({
			actor: z
				.object({
					avatar: z.string().nullable(),
					name: z.string().nullable(),
					steamId: z.string().nullable(),
				})
				.nullable()
				.optional(),
			category: z.string(),
			createdAt: z.string(),
			href: z.string().nullable(),
			id: z.string(),
			message: z.string(),
			read: z.boolean(),
			title: z.string(),
			type: z.string(),
			viewed: z.boolean(),
		})
	),
	nextCursor: z.string().nullable(),
});

export const updatedResponse = z.object({ updated: z.number().int() });

export const notificationSummary = z.object({
	byCategory: z
		.record(
			z.string(),
			z.object({ total: z.number().int(), unread: z.number().int() })
		)
		.describe("Counts per category, within the chosen year"),
	categories: z.array(z.string()),
	years: z
		.array(z.number().int())
		.describe("Years that hold at least one notification, newest first"),
	total: z.number().int(),
	unread: z.number().int(),
	unviewed: z.number().int(),
});
