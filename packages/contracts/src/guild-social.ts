/**
 * The social side of guilds (/api/guilds/*, issue #688): the guild log
 * (events the server records as they happen), invite links, the invite
 * search and the posts on a guild's page. Request schemas the server
 * validates with, response schemas for the OpenAPI document, and the DTO types the web
 * reads. Rank rules are `guildCan` in ./guilds-limits.
 */
import { z } from "zod";

import {
	guildPlayerSchema,
	guildSummarySchema,
	guildTagRefSchema,
} from "./guilds";
import { itemCopySchema } from "./item-copy";
import { historyItemSchema } from "./item-history";
import type { ItemQuality } from "./items";
import { linkCardChoiceSchema } from "./link-card-schemas";
import {
	contentBodySchema,
	POST_MAX_LENGTH,
	pinPostSchema,
	quoteChoiceSchema,
	replyOptionsSchema,
} from "./social";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

/* ---------------------------------- log ----------------------------------- */

/**
 * What the log records, each when it happens (nothing is made up later):
 * founded, joined, left, kicked (by an officer or the owner), promoted and
 * demoted, owner (the guild was handed over), picked (a weekly contract),
 * contract_done (a picked contract finished its week with a medal), drop (a
 * member found or unboxed an item of GUILD_DROP_MIN_QUALITY or better),
 * post_removed (an officer or the owner removed a member's post), level (the
 * guild reached a guild level, #245).
 */
export const GUILD_EVENT_KINDS = [
	"founded",
	"joined",
	"left",
	"kicked",
	"promoted",
	"demoted",
	"owner",
	"picked",
	"contract_done",
	"drop",
	"post_removed",
	"level",
	"giveaway",
	"giveaway_won",
	"pool_added",
] as const;
export type GuildEventKind = (typeof GUILD_EVENT_KINDS)[number];

/**
 * The week's contracts, removed posts, guild-only giveaways and the prize
 * pool: members see them, the public does not.
 */
export const GUILD_MEMBER_EVENT_KINDS: readonly GuildEventKind[] = [
	"picked",
	"contract_done",
	"post_removed",
	"giveaway",
	"giveaway_won",
	"pool_added",
];

/** Items of this quality and above get a line in the finder's guild log. */
export const GUILD_DROP_MIN_QUALITY: ItemQuality = "Legendary";

/** How a member got a rare item: dropped while playing, or out of a chest. */
export const GUILD_DROP_HOWS = ["drop", "unbox"] as const;
export type GuildDropHow = (typeof GUILD_DROP_HOWS)[number];

/** How a player came in: an open guild, a request, an invite or a link. */
export const GUILD_JOIN_VIA = ["open", "request", "invite", "link"] as const;
export type GuildJoinVia = (typeof GUILD_JOIN_VIA)[number];

export const guildEventSchema = z.object({
	at: z.string(),
	/** Who did it, when someone else than `player` did (kick, rank, invite, removed post). */
	by: guildPlayerSchema.nullable(),
	/** Contract name (picked, contract_done). */
	contract: z.string().nullable(),
	/** The item of a drop line, as its copy is now, and how the member got it. */
	drop: z
		.object({
			how: z.enum(GUILD_DROP_HOWS),
			item: historyItemSchema.extend(itemCopySchema.shape),
		})
		.nullable(),
	/** The guild-only giveaway (giveaway, giveaway_won); absent on every other line. */
	giveaway: z
		.object({
			/** Its items are from the prize pool of the guild (#6339). */
			fromPool: z.boolean().optional(),
			number: z.number().int(),
			title: z.string(),
		})
		.optional(),
	id: z.string(),
	/** Names of the items put in the prize pool (pool_added), one per copy. */
	items: z.array(z.string()).optional(),
	kind: z.enum(GUILD_EVENT_KINDS),
	/** The guild level reached (level); absent on every other line. */
	level: z.number().int().optional(),
	medal: z.enum(["bronze", "silver", "gold"]).nullable(),
	/** The player the line is about; null for guild-wide lines. */
	player: guildPlayerSchema.nullable(),
	via: z.enum(GUILD_JOIN_VIA).nullable(),
});
export type GuildEvent = z.infer<typeof guildEventSchema>;

export const guildActivityQuerySchema = z.object({
	/** Older than this event id (the `nextCursor` of the previous page). */
	cursor: z.string().regex(OBJECT_ID_RE).optional(),
	limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const guildActivitySchema = z.object({
	items: z.array(guildEventSchema),
	/** Cursor of the next (older) page; null at the end. */
	nextCursor: z.string().nullable(),
	/** The server clock of this answer. */
	now: z.string(),
});
export type GuildActivity = z.infer<typeof guildActivitySchema>;

/* ------------------------------ invite links ------------------------------ */

/** How long a new invite link works, in days. */
export const GUILD_LINK_DAYS = [1, 7, 30] as const;
/** Use limits offered for a new link (null: no limit until it ends). */
export const GUILD_LINK_USES = [1, 5, 10, 25, null] as const;
/** Links one guild may have open at once. */
export const GUILD_MAX_OPEN_LINKS = 10;
/** Highest use limit a link may have. */
export const GUILD_LINK_MAX_USES = 100;

export const createGuildLinkSchema = z.object({
	days: z
		.number()
		.int()
		.refine(
			(d) => (GUILD_LINK_DAYS as readonly number[]).includes(d),
			"Pick 1, 7 or 30 days"
		),
	/** null: anyone with the link until it ends (seats still cap it). */
	maxUses: z.number().int().min(1).max(GUILD_LINK_MAX_USES).nullable(),
});
export type CreateGuildLinkInput = z.input<typeof createGuildLinkSchema>;

/** The code part of /guilds/invite/<code>. */
export const guildLinkCodeSchema = z
	.string()
	.trim()
	.regex(/^[A-Za-z0-9]{8,16}$/u, "Not an invite link");

export const guildLinkSchema = z.object({
	by: guildPlayerSchema.nullable(),
	code: z.string(),
	createdAt: z.string(),
	expiresAt: z.string(),
	id: z.string(),
	maxUses: z.number().int().nullable(),
	uses: z.number().int(),
});
export type GuildLink = z.infer<typeof guildLinkSchema>;

export const guildLinksSchema = z.object({ items: z.array(guildLinkSchema) });
export type GuildLinks = z.infer<typeof guildLinksSchema>;

/** GET /api/guilds/invite-links/:code: what the link opens, for anyone. */
export const guildLinkPreviewSchema = z.object({
	expiresAt: z.string(),
	guild: guildSummarySchema.extend({ description: z.string() }),
	/** Uses left; null when the link has no limit. */
	usesLeft: z.number().int().nullable(),
	viewer: z.object({
		/** Tag of the viewer's guild; null when in none or signed out. */
		guildTag: z.string().nullable(),
		signedIn: z.boolean(),
	}),
});
export type GuildLinkPreview = z.infer<typeof guildLinkPreviewSchema>;

/** POST /api/guilds/invite-links/:code/join: the guild the player is now in. */
export const guildLinkJoinSchema = z.object({ tag: z.string() });
export type GuildLinkJoin = z.infer<typeof guildLinkJoinSchema>;

/* ----------------------------- invite search ------------------------------ */

export const guildInviteSearchQuerySchema = z.object({
	/** Name prefix or SteamID; empty lists people the officer knows and players online (#1056). */
	q: z.string().trim().max(64).default(""),
});

export const guildInviteCandidateSchema = z.object({
	avatar: z.string(),
	/** Online, and AFK in the game now (#200). */
	away: z.boolean().optional(),
	name: z.string(),
	/** On the site in the last 10 minutes or in game now (#1056). */
	online: z.boolean().optional(),
	/** Why they are suggested ("Friends", "Traded with you"), when they are a contact. */
	reason: z.string().optional(),
	/** free: can be invited; invited: has an open invite; in_guild: in a guild. */
	status: z.enum(["free", "invited", "in_guild"]),
	steamId: z.string(),
	userId: z.string(),
});
export type GuildInviteCandidate = z.infer<typeof guildInviteCandidateSchema>;

export const guildInviteSearchSchema = z.object({
	items: z.array(guildInviteCandidateSchema),
	/**
	 * search: matches of `q`, contacts and online players first; suggested:
	 * no `q`, the officer's contacts and players online (#1056).
	 */
	source: z.enum(["search", "suggested"]),
});
export type GuildInviteSearch = z.infer<typeof guildInviteSearchSchema>;

/* ------------------------------- guild posts ------------------------------ */
// A guild post is an activity post written on the guild's page: the same
// text, likes, comments and reports (/api/social/posts/:id). `guildOnly`
// ones are shown to members of the guild and to staff, nowhere else.

/** POST /api/guilds/:tag/posts. Who may read it is always said, never guessed. */
export const createGuildPostSchema = contentBodySchema(POST_MAX_LENGTH).extend({
	/** true: members of the guild only; false: also in the main feed. */
	guildOnly: z.boolean(),
	...replyOptionsSchema.shape,
	...linkCardChoiceSchema.shape,
	...quoteChoiceSchema.shape,
});
export type CreateGuildPostInput = z.infer<typeof createGuildPostSchema>;

/** PUT /api/guilds/:tag/posts/:postId/pin. */
export const pinGuildPostSchema = pinPostSchema;

/** `guild` of an activity post: the guild page it was written on. */
export const postGuildSchema = guildTagRefSchema.extend({
	/** Only members of the guild (and staff) can read the post. */
	only: z.boolean(),
	/** Pinned on the guild page. */
	pinned: z.boolean(),
});
export type PostGuild = z.infer<typeof postGuildSchema>;

/** What the reader may do with a post on the guild page. */
export interface GuildPostRights {
	canPin: boolean;
	/** Remove it as an officer or the owner (authors and staff: `canDelete`). */
	canRemove: boolean;
}

/** An activity post (GET /api/social/posts/:id has every field) and the rights. */
export const guildPostSchema = z.looseObject({
	canDelete: z.boolean(),
	canPin: z.boolean(),
	canRemove: z.boolean(),
	commentCount: z.number().int(),
	createdAt: z.string(),
	guild: postGuildSchema.nullable(),
	html: z.string(),
	id: z.string(),
	likeCount: z.number().int(),
	liked: z.boolean(),
	message: z.string(),
});

/** The written post, and the daily task it paid (public posts, as in the feed). */
export const guildPostCreatedSchema = z.object({
	post: guildPostSchema,
	reward: z
		.object({
			gems: z.number().int(),
			streak: z.number().int().optional(),
			task: z.string(),
		})
		.nullable(),
});

export const guildPostPageSchema = z.object({
	/** Newest first, without the pinned post. */
	items: z.array(guildPostSchema),
	nextCursor: z.string().nullable(),
	/** The pinned post, on the first page only. */
	pinned: guildPostSchema.nullable(),
	/** The viewer is in this guild and may write here. */
	viewer: z.object({ canPost: z.boolean() }),
});
/** GET /api/guilds/:tag/posts, with the post type of the reader's side. */
export interface GuildPostPage<Post> {
	items: (GuildPostRights & Post)[];
	nextCursor: string | null;
	pinned: (GuildPostRights & Post) | null;
	viewer: { canPost: boolean };
}
