// Response schemas (OpenAPI) of the players list and the team list. They
// mirror AdminUserPage and StaffList in @hype/contracts; dates are ISO strings.
import { z } from "zod";

const isoDate = z.string().nullable();
const count = z.number().int().min(0);

const adminUserRowSchema = z.object({
	avatar: z.string(),
	banExpires: isoDate.describe("End of a timed ban; null for a permanent one"),
	banned: z.boolean(),
	createdAt: isoDate,
	id: z.string(),
	joinedAt: isoDate.describe("Profile join date (sort=joined)"),
	lastSeenWebAt: isoDate,
	name: z.string(),
	plusLifetime: z.boolean(),
	plusStaffPerk: z
		.boolean()
		.describe("Titan Plus is only the staff perk: not a subscriber"),
	plusUntil: isoDate.describe("End of Titan Plus; may be in the past"),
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
			expiresAt: isoDate.describe("End of the role; null = permanent"),
			flags: z.string().describe('SourceMod flags, "abc:80" (80 = immunity)'),
			id: z.string(),
			image: z.string().nullable(),
			name: z.string(),
			nickname: z.string(),
			role: z.string(),
			steamId: z.string(),
		})
	),
});
