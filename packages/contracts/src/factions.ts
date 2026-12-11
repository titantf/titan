/**
 * Factions contracts (/api/factions/*): request schemas the server validates
 * with, response schemas for the OpenAPI document, and the DTO types web and
 * native read. Rules and constants live in ./factions-limits (zod-free).
 */
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import {
	FACTION_COLORS,
	FACTION_DESCRIPTION_MAX,
	FACTION_EMBLEMS,
	FACTION_JOIN_MODES,
	FACTION_NAME_MAX,
	FACTION_NAME_MIN,
	FACTION_NAME_RE,
	FACTION_PENDING_KINDS,
	FACTION_RANKS,
	FACTION_RESERVED_TAGS,
	FACTION_TAG_RE,
	normalizeFactionName,
	normalizeFactionTag,
} from "./factions-limits";

const STEAMID64_RE = /^\d{17}$/u;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

/* ------------------------------ input schemas ----------------------------- */

/** A tag as typed in a URL or a form: trimmed and upper-cased, then checked. */
export const factionTagSchema = z
	.string()
	.max(16)
	.transform(normalizeFactionTag)
	.pipe(z.string().regex(FACTION_TAG_RE, "2 to 5 letters or digits"));

/** A tag a faction may take: the format plus the reserved list. */
export const newFactionTagSchema = factionTagSchema.refine(
	(tag) => !FACTION_RESERVED_TAGS.includes(tag),
	"This tag is reserved"
);

export const factionNameSchema = z
	.string()
	.max(FACTION_NAME_MAX * 2)
	.transform(normalizeFactionName)
	.pipe(
		z
			.string()
			.min(FACTION_NAME_MIN, `At least ${FACTION_NAME_MIN} characters`)
			.max(FACTION_NAME_MAX, `At most ${FACTION_NAME_MAX} characters`)
			.regex(FACTION_NAME_RE, "Letters, numbers and single spaces only")
	);

const descriptionSchema = z.string().trim().max(FACTION_DESCRIPTION_MAX);

/** POST /api/factions */
export const createFactionSchema = z.object({
	color: z.enum(FACTION_COLORS),
	description: descriptionSchema.default(""),
	emblem: z.enum(FACTION_EMBLEMS),
	joinMode: z.enum(FACTION_JOIN_MODES).default("request"),
	name: factionNameSchema,
	tag: newFactionTagSchema,
});
export type CreateFactionInput = z.input<typeof createFactionSchema>;

/** PATCH /api/factions/:tag (owner) */
export const updateFactionSchema = z
	.object({
		color: z.enum(FACTION_COLORS).optional(),
		description: descriptionSchema.optional(),
		emblem: z.enum(FACTION_EMBLEMS).optional(),
		joinMode: z.enum(FACTION_JOIN_MODES).optional(),
	})
	.refine(
		(v) => Object.values(v).some((x) => x !== undefined),
		"Nothing to change"
	);
export type UpdateFactionInput = z.input<typeof updateFactionSchema>;

/** POST /api/factions/:tag/invites (officer, owner) */
export const factionInviteSchema = z.object({
	steamId: z.string().trim().regex(STEAMID64_RE, "Enter a SteamID64"),
});
export type FactionInviteInput = z.input<typeof factionInviteSchema>;

/** PUT /api/factions/:tag/members/:userId/rank (owner) */
export const factionRankSchema = z.object({
	rank: z.enum(["officer", "member"]),
});
export type FactionRankInput = z.input<typeof factionRankSchema>;

/** POST /api/factions/:tag/transfer (owner) */
export const factionTransferSchema = z.object({
	userId: z.string().regex(OBJECT_ID_RE, "Invalid id"),
});
export type FactionTransferInput = z.input<typeof factionTransferSchema>;

/** PATCH /api/factions/admin/:id (staff, mod): new name and/or tag plus a reason. */
export const staffFactionRenameSchema = z
	.object({
		name: factionNameSchema.optional(),
		reason: staffReasonSchema.shape.reason,
		tag: newFactionTagSchema.optional(),
	})
	.refine((v) => v.name !== undefined || v.tag !== undefined, {
		message: "Give a new name or a new tag",
		path: ["name"],
	});
export type StaffFactionRenameInput = z.input<typeof staffFactionRenameSchema>;

/** DELETE /api/factions/admin/:id (staff, admin) */
export const staffFactionDisbandSchema = staffReasonSchema;

/* ----------------------------- response schemas --------------------------- */

const rankEnum = z.enum(FACTION_RANKS);

/** The chip shown next to a member's name. */
export const factionTagRefSchema = z.object({
	color: z.string(),
	name: z.string(),
	tag: z.string(),
});
export type FactionTagRef = z.infer<typeof factionTagRefSchema>;

export const factionSummarySchema = z.object({
	color: z.string(),
	createdAt: z.string(),
	emblem: z.string(),
	id: z.string(),
	joinMode: z.enum(FACTION_JOIN_MODES),
	memberCap: z.number().int(),
	memberCount: z.number().int(),
	name: z.string(),
	/** Play time of all members, hours with one decimal. */
	playtimeHours: z.number(),
	/** Leaderboard position (1 = most XP); null outside the leaderboard. */
	position: z.number().int().nullable(),
	/** Total XP of all members. */
	score: z.number(),
	tag: z.string(),
});
export type FactionSummary = z.infer<typeof factionSummarySchema>;

export const factionMemberSchema = z.object({
	avatar: z.string(),
	/** Hours played, one decimal; null when never tracked. */
	hoursPlayed: z.number().nullable(),
	joinedAt: z.string(),
	level: z.number().int(),
	name: z.string(),
	nameColor: z.string(),
	rank: rankEnum,
	steamId: z.string(),
	userId: z.string(),
	xp: z.number(),
});
export type FactionMemberDto = z.infer<typeof factionMemberSchema>;

export const factionPlayerSchema = z.object({
	avatar: z.string(),
	name: z.string(),
	steamId: z.string(),
	userId: z.string(),
});
export type FactionPlayer = z.infer<typeof factionPlayerSchema>;

/** An open invite or join request as the faction's officers see it. */
export const factionPendingSchema = z.object({
	createdAt: z.string(),
	expiresAt: z.string(),
	id: z.string(),
	kind: z.enum(FACTION_PENDING_KINDS),
	player: factionPlayerSchema,
});
export type FactionPendingDto = z.infer<typeof factionPendingSchema>;

export const factionDetailSchema = z.object({
	faction: factionSummarySchema.extend({
		description: z.string(),
		owner: factionPlayerSchema.nullable(),
	}),
	members: z.array(factionMemberSchema),
	/** Open invites and requests; null unless the viewer is an officer or the owner. */
	pending: z
		.object({
			invites: z.array(factionPendingSchema),
			requests: z.array(factionPendingSchema),
		})
		.nullable(),
	viewer: z.object({
		/** Signed in and in no faction: may join, request or accept an invite here. */
		canJoin: z.boolean(),
		/** The viewer's own open invite or request for this faction. */
		pending: z.enum(FACTION_PENDING_KINDS).nullable(),
		/** The viewer's rank here; null when not a member. */
		rank: rankEnum.nullable(),
		signedIn: z.boolean(),
		/** Staff tools: rename (mod) and disband (admin). */
		staff: z.object({ disband: z.boolean(), rename: z.boolean() }),
	}),
});
export type FactionDetail = z.infer<typeof factionDetailSchema>;

/** An invite or request as the player sees it (GET /api/factions/me). */
export const myFactionPendingSchema = z.object({
	createdAt: z.string(),
	expiresAt: z.string(),
	faction: factionSummarySchema,
	id: z.string(),
	kind: z.enum(FACTION_PENDING_KINDS),
});
export type MyFactionPending = z.infer<typeof myFactionPendingSchema>;

export const myFactionsSchema = z.object({
	invites: z.array(myFactionPendingSchema),
	membership: z
		.object({ faction: factionSummarySchema, rank: rankEnum })
		.nullable(),
	requests: z.array(myFactionPendingSchema),
});
export type MyFactions = z.infer<typeof myFactionsSchema>;

export const factionPageSchema = z.object({
	items: z.array(factionSummarySchema),
	limit: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	total: z.number().int(),
});

/** POST /api/factions/:tag/join answers what happened. */
export const factionJoinResultSchema = z.object({
	status: z.enum(["joined", "requested"]),
});
export type FactionJoinResult = z.infer<typeof factionJoinResultSchema>;

export const factionOkSchema = z.object({ ok: z.literal(true) });
