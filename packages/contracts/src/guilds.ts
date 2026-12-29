/**
 * Guilds contracts (/api/guilds/*): request schemas the server validates
 * with, response schemas for the OpenAPI document, and the DTO types web and
 * native read. Rules and constants live in ./guilds-limits (zod-free).
 */
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import { guildLookKey } from "./guild-keys";
import {
	GUILD_NAME_BANNED_MESSAGE,
	guildTagReserved,
	hasBannedGuildWord,
} from "./guild-names";
import {
	GUILD_COLORS,
	GUILD_DESCRIPTION_MAX,
	GUILD_EMBLEMS,
	GUILD_JOIN_MODES,
	GUILD_NAME_MAX,
	GUILD_NAME_MIN,
	GUILD_NAME_RE,
	GUILD_PENDING_KINDS,
	GUILD_RANK_LABELS,
	GUILD_RANKS,
	GUILD_TAG_RE,
	normalizeGuildName,
	normalizeGuildTag,
} from "./guilds-limits";
import { BANNER_PATTERNS, BANNER_PATTERNS_EARNED } from "./guilds-rules";

const STEAMID64_RE = /^\d{17}$/u;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

/* ------------------------------ input schemas ----------------------------- */

/** A tag as typed in a URL or a form: trimmed and upper-cased, then checked. */
export const guildTagSchema = z
	.string()
	.max(16)
	.transform(normalizeGuildTag)
	.pipe(z.string().regex(GUILD_TAG_RE, "2 to 5 letters or digits"));

const VISIBLE_MESSAGE = "Use visible letters or digits";

/** A tag a guild may take: the format plus the reserved list. */
export const newGuildTagSchema = guildTagSchema
	.refine((tag) => guildLookKey(tag) !== "", VISIBLE_MESSAGE)
	.refine((tag) => !guildTagReserved(tag), "This tag is reserved");

export const guildNameSchema = z
	.string()
	.max(GUILD_NAME_MAX * 2)
	.transform(normalizeGuildName)
	.pipe(
		z
			.string()
			.min(GUILD_NAME_MIN, `At least ${GUILD_NAME_MIN} characters`)
			.max(GUILD_NAME_MAX, `At most ${GUILD_NAME_MAX} characters`)
			.regex(GUILD_NAME_RE, "Letters, numbers and single spaces only")
			.refine((name) => !hasBannedGuildWord(name), GUILD_NAME_BANNED_MESSAGE)
	);

const bannerPatternEnum = z.enum([
	...BANNER_PATTERNS,
	...BANNER_PATTERNS_EARNED,
]);

const descriptionSchema = z.string().trim().max(GUILD_DESCRIPTION_MAX);

/** POST /api/guilds */
export const createGuildSchema = z.object({
	color: z.enum(GUILD_COLORS),
	description: descriptionSchema.default(""),
	emblem: z.enum(GUILD_EMBLEMS),
	joinMode: z.enum(GUILD_JOIN_MODES).default("request"),
	name: guildNameSchema,
	tag: newGuildTagSchema,
});
export type CreateGuildInput = z.input<typeof createGuildSchema>;

/** PATCH /api/guilds/:tag (owner) */
export const updateGuildSchema = z
	.object({
		color: z.enum(GUILD_COLORS).optional(),
		description: descriptionSchema.optional(),
		emblem: z.enum(GUILD_EMBLEMS).optional(),
		joinMode: z.enum(GUILD_JOIN_MODES).optional(),
		/** Needs the guild level of the pattern (guilds-rules `patternLevel`). */
		pattern: bannerPatternEnum.optional(),
	})
	.refine(
		(v) => Object.values(v).some((x) => x !== undefined),
		"Nothing to change"
	);
export type UpdateGuildInput = z.input<typeof updateGuildSchema>;

/** POST /api/guilds/:tag/invites (officer, owner) */
export const guildInviteSchema = z.object({
	steamId: z.string().trim().regex(STEAMID64_RE, "Enter a SteamID64"),
});
export type GuildInviteInput = z.input<typeof guildInviteSchema>;

/** PUT /api/guilds/:tag/members/:userId/rank (owner) */
export const guildRankSchema = z.object({
	rank: z.enum(["officer", "member"]),
});
export type GuildRankInput = z.input<typeof guildRankSchema>;

/** POST /api/guilds/:tag/transfer (owner) */
export const guildTransferSchema = z.object({
	userId: z.string().regex(OBJECT_ID_RE, "Invalid id"),
});
export type GuildTransferInput = z.input<typeof guildTransferSchema>;

/** PATCH /api/guilds/admin/:id (staff, mod): new name and/or tag plus a reason. */
export const staffGuildRenameSchema = z
	.object({
		name: guildNameSchema.optional(),
		reason: staffReasonSchema.shape.reason,
		tag: newGuildTagSchema.optional(),
	})
	.refine((v) => v.name !== undefined || v.tag !== undefined, {
		message: "Give a new name or a new tag",
		path: ["name"],
	});
export type StaffGuildRenameInput = z.input<typeof staffGuildRenameSchema>;

/** POST /api/guilds/admin/:id/owner (staff, admin): the member who gets the guild. */
export const staffGuildOwnerSchema = guildTransferSchema.extend({
	reason: staffReasonSchema.shape.reason,
});
export type StaffGuildOwnerInput = z.input<typeof staffGuildOwnerSchema>;

/** DELETE /api/guilds/admin/:id (staff, admin) */
export const staffGuildDisbandSchema = staffReasonSchema;

/* ----------------------------- response schemas --------------------------- */

/** The stored rank; players see it as GUILD_RANK_LABELS (#1298). */
const rankShownAs = GUILD_RANKS.map((r) => `${GUILD_RANK_LABELS[r]} (${r})`);
const rankEnum = z
	.enum(GUILD_RANKS)
	.describe(`Stored rank. Shown as ${rankShownAs.join(", ")}.`);

/** The chip shown next to a member's name. */
export const guildTagRefSchema = z.object({
	color: z.string(),
	/** The guild's emblem (GUILD_EMBLEMS), drawn beside the tag (#766). */
	emblem: z.string().optional(),
	name: z.string(),
	tag: z.string(),
});
export type GuildTagRef = z.infer<typeof guildTagRefSchema>;

/** The guild boards: this season (the default, #1207) or all time. */
export const GUILD_RANKING_BOARDS = ["season", "all"] as const;
export type GuildRankingBoard = (typeof GUILD_RANKING_BOARDS)[number];

export const guildSummarySchema = z.object({
	color: z.string(),
	createdAt: z.string(),
	emblem: z.string(),
	/** Guild XP the members added; the level is guilds-rules `guildLevel` (#245). */
	guildXp: z.number().int(),
	id: z.string(),
	joinMode: z.enum(GUILD_JOIN_MODES),
	memberCap: z.number().int(),
	memberCount: z.number().int(),
	name: z.string(),
	/** The banner pattern the owner picked; null: drawn from the guild's id. */
	pattern: bannerPatternEnum.nullable(),
	/** Play time of all members, hours with one decimal. */
	playtimeHours: z.number(),
	/**
	 * Place on the board asked for (the season board unless the list asked
	 * for all time); null outside the leaderboard (a search).
	 */
	position: z.number().int().nullable(),
	/** Total XP of all members (the all-time board). */
	score: z.number(),
	/** Season the season numbers are of; null before Season 1. */
	season: z.number().int().nullable(),
	/** Weekly scores of this season (the guild's contracts), added up. */
	seasonPoints: z.number(),
	/** The season ranking: members' season XP plus seasonPoints (guilds-rules `seasonScoreOf`). */
	seasonScore: z.number(),
	/** Members' XP this season. */
	seasonXp: z.number(),
	tag: z.string(),
});
export type GuildSummary = z.infer<typeof guildSummarySchema>;

export const guildMemberSchema = z.object({
	avatar: z.string(),
	/** Hours played, one decimal; null when never tracked. */
	hoursPlayed: z.number().nullable(),
	joinedAt: z.string(),
	level: z.number().int(),
	name: z.string(),
	nameColor: z.string(),
	rank: rankEnum,
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths: z.number().int().min(1).optional(),
	steamId: z.string(),
	userId: z.string(),
	xp: z.number(),
});
export type GuildMemberDto = z.infer<typeof guildMemberSchema>;

export const guildPlayerSchema = z.object({
	avatar: z.string(),
	name: z.string(),
	steamId: z.string(),
	userId: z.string(),
});
export type GuildPlayer = z.infer<typeof guildPlayerSchema>;

/** An open invite or join request as the guild's officers see it. */
export const guildPendingSchema = z.object({
	createdAt: z.string(),
	expiresAt: z.string(),
	id: z.string(),
	kind: z.enum(GUILD_PENDING_KINDS),
	player: guildPlayerSchema,
});
export type GuildPendingDto = z.infer<typeof guildPendingSchema>;

export const guildDetailSchema = z.object({
	guild: guildSummarySchema.extend({
		description: z.string(),
		owner: guildPlayerSchema.nullable(),
	}),
	members: z.array(guildMemberSchema),
	/** Open invites and requests; null unless the viewer is an officer, the owner or root. */
	pending: z
		.object({
			invites: z.array(guildPendingSchema),
			requests: z.array(guildPendingSchema),
		})
		.nullable(),
	viewer: z.object({
		/** Signed in and in no guild: may join, request or accept an invite here. */
		canJoin: z.boolean(),
		/** Tag of the viewer's own guild (this one or another); null when in none. */
		guildTag: z.string().nullable(),
		/** The viewer's own open invite or request for this guild. */
		pending: z.enum(GUILD_PENDING_KINDS).nullable(),
		/** The viewer's rank here; null when not a member. */
		rank: rankEnum.nullable(),
		signedIn: z.boolean(),
		/** Staff tools: rename (mod), disband (admin) and `manage`, the owner's tools for root in a guild of somebody else. */
		staff: z.object({
			disband: z.boolean(),
			manage: z.boolean(),
			rename: z.boolean(),
		}),
		/** The signed-in viewer's user id (marks "you" on the HQ); null signed out. */
		userId: z.string().nullable(),
	}),
});
export type GuildDetail = z.infer<typeof guildDetailSchema>;

/** An invite or request as the player sees it (GET /api/guilds/me). */
export const myGuildPendingSchema = z.object({
	createdAt: z.string(),
	expiresAt: z.string(),
	guild: guildSummarySchema,
	id: z.string(),
	kind: z.enum(GUILD_PENDING_KINDS),
});
export type MyGuildPending = z.infer<typeof myGuildPendingSchema>;

export const myGuildsSchema = z.object({
	invites: z.array(myGuildPendingSchema),
	membership: z
		.object({ guild: guildSummarySchema, rank: rankEnum })
		.nullable(),
	requests: z.array(myGuildPendingSchema),
});
export type MyGuilds = z.infer<typeof myGuildsSchema>;

export const guildPageSchema = z.object({
	items: z.array(guildSummarySchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});

/** POST /api/guilds/:tag/join answers what happened. */
export const guildJoinResultSchema = z.object({
	status: z.enum(["joined", "requested"]),
});
export type GuildJoinResult = z.infer<typeof guildJoinResultSchema>;

export const guildOkSchema = z.object({ ok: z.literal(true) });
