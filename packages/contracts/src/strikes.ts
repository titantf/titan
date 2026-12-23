// Strikes (#221): warnings that count, for players and staff alike. The third
// active strike (the limit is a setting) is a permanent ban everywhere, and a
// staff member loses their staff rights with it. Strikes do not expire; they
// can be taken back, which lifts the automatic ban that hung on them. Shared by
// the API (/api/admin/users/:id/strikes, /api/me/strikes), the staff console
// and the player's own list on the Ban Board and the ban screen.
import { z } from "zod";

/**
 * Where a strike came from.
 * - `website`: a staff member, on the player's admin page.
 * - `game`: a staff member, in game (`!strike` or the admin menu).
 * - `false-ban`: automatic, for the staff member whose ban a review called
 *   false.
 */
export const STRIKE_SOURCES = ["website", "game", "false-ban"] as const;
export type StrikeSource = (typeof STRIKE_SOURCES)[number];

export const STRIKE_SOURCE_TEXT: Record<StrikeSource, string> = {
	"false-ban": "False ban",
	game: "In game",
	website: "Website",
};

/**
 * What happens to the permanent ban of a strike that reached the limit when
 * the giver's staff role covers only some servers. Such a ban is not made in
 * their name: it waits for staff with rights on every server.
 */
export const STRIKE_CONFIRMS = ["waiting", "confirmed", "declined"] as const;
export type StrikeConfirm = (typeof STRIKE_CONFIRMS)[number];

/** Defaults until root saves the settings. */
export const STRIKE_DEFAULTS = {
	/** The strike that reaches the limit bans for good by itself. */
	autoBan: true,
	/** Active strikes that make a permanent ban. */
	limit: 3,
} as const;

export const STRIKE_LIMITS = {
	/** Longest ban a warning strike may carry (longer goes through Ban). */
	maxBanMinutes: 30 * 1440,
	maxEvidence: 1000,
	maxLimit: 10,
	maxReason: 300,
	minLimit: 2,
	minReason: 3,
} as const;

/** "Strike 2 of 3": the same words in game, in the inbox and on the site. */
export const strikeCountText = (count: number, limit: number): string =>
	`Strike ${Math.min(count, limit)} of ${limit}`;

const strikeReason = z
	.string()
	.trim()
	.min(STRIKE_LIMITS.minReason)
	.max(STRIKE_LIMITS.maxReason);

/** Why a strike is taken back or its ban decided: same length as other staff reasons. */
const staffReason = z.string().trim().min(3).max(500);

/** POST /api/admin/users/:id/strikes. */
export const strikeInputSchema = z.object({
	/** Also ban for this long; unset is a warning only. */
	banMinutes: z
		.number()
		.int()
		.min(1)
		.max(STRIKE_LIMITS.maxBanMinutes)
		.optional(),
	/** Links or a note: a clip, a screenshot, a report number. */
	evidence: z.string().trim().max(STRIKE_LIMITS.maxEvidence).optional(),
	reason: strikeReason,
});
export type StrikeInput = z.infer<typeof strikeInputSchema>;

/** POST /api/admin/strikes/:id/remove. */
export const strikeRemoveInputSchema = z.object({ reason: staffReason });
export type StrikeRemoveInput = z.infer<typeof strikeRemoveInputSchema>;

/** POST /api/admin/strikes/:id/confirm: make the waiting permanent ban, or not. */
export const strikeConfirmInputSchema = z.object({
	ban: z.boolean(),
	reason: staffReason,
});
export type StrikeConfirmInput = z.infer<typeof strikeConfirmInputSchema>;

export const strikeSettingsSchema = z.object({
	autoBan: z.boolean(),
	limit: z
		.number()
		.int()
		.min(STRIKE_LIMITS.minLimit)
		.max(STRIKE_LIMITS.maxLimit),
});
export type StrikeSettings = z.infer<typeof strikeSettingsSchema>;

export const strikeSettingsInputSchema = strikeSettingsSchema.extend({
	reason: staffReason,
});
export type StrikeSettingsInput = z.infer<typeof strikeSettingsInputSchema>;

export const strikeSettingsResponse = strikeSettingsSchema.extend({
	updatedAt: z.string().nullable(),
});
export type StrikeSettingsResponse = z.infer<typeof strikeSettingsResponse>;

const strikePerson = z.object({
	avatar: z.string().nullable(),
	id: z.string(),
	name: z.string(),
	steamId: z.string().nullable(),
});

/** What the player sees of their own strike: no staff names, no evidence. */
export const ownStrikeSchema = z.object({
	createdAt: z.string(),
	id: z.string(),
	reason: z.string(),
	removedAt: z.string().nullable(),
	/** The game server it was given on; null for the website. */
	serverName: z.string().nullable(),
	source: z.enum(STRIKE_SOURCES),
});
export type OwnStrike = z.infer<typeof ownStrikeSchema>;

/** GET /api/me/strikes. */
export const ownStrikesResponse = z.object({
	/** Strikes that count now. */
	active: z.number().int(),
	items: z.array(ownStrikeSchema),
	limit: z.number().int(),
});
export type OwnStrikesResponse = z.infer<typeof ownStrikesResponse>;

export const strikeSchema = ownStrikeSchema.extend({
	/** This strike reached the limit and caused an automatic ban. */
	autoBanned: z.boolean(),
	/** The viewer may confirm or decline the waiting permanent ban. */
	canConfirm: z.boolean(),
	/** The viewer may take it back. */
	canRemove: z.boolean(),
	/** The permanent ban that waited for staff with rights everywhere, if any. */
	confirm: z.enum(STRIKE_CONFIRMS).nullable(),
	confirmedBy: strikePerson.nullable(),
	confirmReason: z.string().nullable(),
	evidence: z.string().nullable(),
	/** Null when it was automatic. */
	givenBy: strikePerson.nullable(),
	removedBy: strikePerson.nullable(),
	removeReason: z.string().nullable(),
	/** The ban review behind an automatic strike. */
	reviewId: z.string().nullable(),
});
export type Strike = z.infer<typeof strikeSchema>;

/** GET /api/admin/users/:id/strikes (newest first). */
export const strikesResponse = z.object({
	active: z.number().int(),
	autoBan: z.boolean(),
	/** The viewer may give this person a strike. */
	canGive: z.boolean(),
	/** Some or all strikes are left out: only higher ranks see staff strikes. */
	hidden: z.boolean(),
	items: z.array(strikeSchema),
	limit: z.number().int(),
});
export type StrikesResponse = z.infer<typeof strikesResponse>;

export const strikeGivenResponse = z.object({
	active: z.number().int(),
	/** Banned for good by this strike. */
	banned: z.boolean(),
	id: z.string(),
	limit: z.number().int(),
	ok: z.literal(true),
	/** The permanent ban waits for staff with rights on every server. */
	waiting: z.boolean(),
});
export type StrikeGivenResponse = z.infer<typeof strikeGivenResponse>;

export const strikeRemovedResponse = z.object({
	active: z.number().int(),
	limit: z.number().int(),
	ok: z.literal(true),
	/** The automatic ban that depended on it was lifted. */
	unbanned: z.boolean(),
});
export type StrikeRemovedResponse = z.infer<typeof strikeRemovedResponse>;

export const strikeConfirmedResponse = z.object({
	banned: z.boolean(),
	ok: z.literal(true),
});
export type StrikeConfirmedResponse = z.infer<typeof strikeConfirmedResponse>;
