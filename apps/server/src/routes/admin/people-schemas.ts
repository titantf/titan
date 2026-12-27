// Response schemas (OpenAPI) of the players list, the team list and the staff
// activity overview. They mirror AdminUserPage, TeamList and StaffActivity in
// @hype/contracts; dates are ISO strings.
import { ADMIN_RANKS } from "@hype/contracts/admin-xp";
import { z } from "zod";

const isoDate = z.string().nullable();
const count = z.number().int().min(0);

const adminUserRowSchema = z.object({
	avatar: z.string(),
	away: z
		.boolean()
		.optional()
		.describe("Online, and AFK in the game now; only with near=1"),
	banExpires: isoDate.describe("End of a timed ban; null for a permanent one"),
	banned: z.boolean(),
	createdAt: isoDate,
	id: z.string(),
	joinedAt: isoDate.describe("Profile join date (sort=joined)"),
	lastSeenWebAt: isoDate,
	name: z.string(),
	online: z
		.boolean()
		.optional()
		.describe("On the site or in game now; only with near=1"),
	plusLifetime: z.boolean(),
	plusStaffPerk: z
		.boolean()
		.describe("Titan Plus is only the staff perk: not a subscriber"),
	plusUntil: isoDate.describe("End of Titan Plus; may be in the past"),
	reason: z
		.string()
		.nullable()
		.optional()
		.describe('Why they are suggested ("Played together 2h ago"); near=1'),
	role: z.string(),
	steamId: z.string(),
	username: z.string().nullable(),
});

export const adminUserPageSchema = z.object({
	counts: z
		.object({ all: count, banned: count, plus: count, staff: count })
		.optional()
		.describe("Totals for the filter chips; only with counts=1"),
	items: z.array(adminUserRowSchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	total: count,
});

export const staffListSchema = z.object({
	items: z.array(
		z.object({
			grant: z
				.object({
					expiresAt: isoDate.describe("End of the role; null = permanent"),
					flags: z
						.string()
						.describe('SourceMod flags, "abc:80" (80 = immunity)'),
					nickname: z.string(),
					servers: z
						.array(z.string())
						.describe(
							'Where the in-game flags apply: ["*"] every server, else server ids and tag:<mode>'
						),
					twoStep: z
						.boolean()
						.optional()
						.describe("Two-step sign-in is set up; missing when not known"),
				})
				.optional()
				.describe("The role's settings; only for owners"),
			id: z.string(),
			image: z.string().nullable().describe("The avatar they chose"),
			level: z.number().int(),
			name: z.string(),
			nextLevelXp: z.number().int(),
			rank: z.enum(ADMIN_RANKS),
			rankName: z.string(),
			role: z.string(),
			steamId: z.string(),
			today: z.object({ cap: z.number().int(), xp: z.number().int() }),
			xp: z.number().int(),
		})
	),
});

/** `days=`: STAFF_ACTIVITY_DAYS as text, the way a query string carries them. */
export const staffActivityQuerySchema = z.object({
	days: z.enum(["7", "30"]).default("7"),
});

export const staffActivitySchema = z.object({
	days: z.number().int(),
	items: z.array(
		z.object({
			actions: z.object({
				appeals: count,
				bans: count,
				content: count.describe("Gallery decisions and spam removed"),
				discord: count,
				kicks: count,
				mutes: count.describe("Mutes and gags"),
				other: count.describe("Events hosted and server issues"),
				tickets: count.describe("Reports and tickets closed"),
				warnings: count,
			}),
			followups: z.object({
				review: count.describe("Written, waiting for an owner"),
				waiting: count.describe("Asked and not written yet, or sent back"),
			}),
			hours: z
				.number()
				.nullable()
				.describe("On the game servers in the period; null without a SteamID"),
			id: z.string(),
			image: z.string().nullable().describe("The avatar they chose"),
			lastActionAt: isoDate.describe("Last action ever; null = never"),
			name: z.string(),
			role: z.string(),
			steamId: z.string(),
			total: count,
		})
	),
});

export const staffServerChoicesSchema = z.object({
	modes: z.array(
		z.object({
			count: count.describe("Listed servers carrying the tag"),
			id: z.string().describe("Scope entry, tag:<tag>"),
			label: z.string(),
		})
	),
	servers: z.array(
		z.object({
			id: z.string().describe("Game server id (scope entry)"),
			label: z.string(),
			live: z.boolean(),
			name: z.string(),
			region: z.string(),
			tags: z.array(z.string()),
		})
	),
});
