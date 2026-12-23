// Response schemas (documentation only) for the external core surfaces in
// `/api/openapi.json`. Types for clients live in `@hype/contracts/core`.
import { AGE_BRACKETS } from "@hype/contracts/age";
import { flairLoadoutSchema } from "@hype/contracts/flair";
import { STAFF_GATE_STATES } from "@hype/contracts/two-step";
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
	ban: z
		.object({
			createdAt: z.string(),
			expiresAt: z.string().nullable().describe("Null while permanent"),
			id: z.string(),
			permanent: z.boolean(),
			reason: z.string(),
		})
		.nullable()
		.describe(
			"Set while a ban locks the account out (403 BANNED on every other route)"
		),
	contributor: z
		.object({
			repos: z.array(z.object({ commits: z.number(), repo: z.string() })),
		})
		.nullable()
		.optional()
		.describe("The Contributor mark beside the player's name; null without"),
	flair: flairLoadoutSchema
		.nullable()
		.optional()
		.describe("Worn flair ids by kind (hat, frame, backdrop); null without"),
	inGame: z
		.boolean()
		.optional()
		.describe("Signed in from the game: some actions need Steam (403 SCOPE)"),
	level: z.number().int(),
	levelProgress: z.number().describe("0 to 1 inside the level"),
	newItems: z
		.number()
		.int()
		.optional()
		.describe("Inventory items the player has not looked at yet"),
	playing: z
		.object({
			address: z.string(),
			country: z.string(),
			server: z.string(),
		})
		.nullable()
		.optional()
		.describe("The game server the player is on right now; null when none"),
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
	rebirths: z
		.number()
		.int()
		.min(1)
		.optional()
		.describe(
			"Rebirths so far (absent without one); `level` counts since the last"
		),
	seenBadges: z
		.array(z.string())
		.describe('"New" badge ids this account has opened'),
	timezone: z
		.string()
		.nullable()
		.optional()
		.describe(
			'Zone in use ("Asia/Singapore"): picked in settings, or on Auto the last one the browser reported; null when unset'
		),
	timezoneAuto: z
		.boolean()
		.optional()
		.describe("Follows the browser; false when picked by hand"),
	twoStep: z
		.object({
			enforceAt: z.string().nullable(),
			role: z
				.string()
				.describe(
					'The real role: user.role is "user" while staff tools are closed'
				),
			state: z.enum(STAFF_GATE_STATES),
		})
		.optional()
		.describe("Two-step sign-in; staff accounts only"),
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

export const readStateResponse = z.object({ read: z.array(z.string()) });

export const launcherNotifications = z.object({
	enabled: z.boolean().describe('The "Launcher" switch; off = no items'),
	items: z
		.array(
			z.object({
				body: z.string(),
				category: z.string(),
				createdAt: z.string(),
				group: z.string().describe("Those of one group are shown as one"),
				groupLabel: z.string(),
				href: z.string().nullable(),
				id: z.string(),
				title: z.string(),
				type: z.string(),
			})
		)
		.describe("Unread, from the last 10 minutes, oldest first"),
	quietInGame: z.boolean().describe("Show nothing while a game runs"),
	read: z
		.array(z.string())
		.describe("Of the `shown` ids: read or deleted since"),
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
