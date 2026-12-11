// Faction rules shared by the server, the database models and the clients.
// No imports (zod-free, see zod-free.test.ts): client components read these
// constants without pulling a schema library into their bundle.

/** Most members a faction can have (owner included). */
export const FACTION_MEMBER_CAP = 50;

/** Ranks, highest first. Exactly one owner per faction. */
export const FACTION_RANKS = ["owner", "officer", "member"] as const;
export type FactionRank = (typeof FACTION_RANKS)[number];

/** open: anyone joins; request: officers accept requests; invite: invited players only. */
export const FACTION_JOIN_MODES = ["open", "request", "invite"] as const;
export type FactionJoinMode = (typeof FACTION_JOIN_MODES)[number];

export const FACTION_PENDING_KINDS = ["invite", "request"] as const;
export type FactionPendingKind = (typeof FACTION_PENDING_KINDS)[number];

/** Emblem keys; the web maps each to an icon. */
export const FACTION_EMBLEMS = [
	"shield",
	"sword",
	"skull",
	"crown",
	"flame",
	"bolt",
	"star",
	"crosshair",
	"rocket",
	"wrench",
] as const;
export type FactionEmblem = (typeof FACTION_EMBLEMS)[number];

/** Fixed colour palette (hex); a faction picks one, nothing else is stored. */
export const FACTION_COLORS = [
	"#ef4444",
	"#f97316",
	"#eab308",
	"#22c55e",
	"#14b8a6",
	"#3b82f6",
	"#6366f1",
	"#a855f7",
	"#ec4899",
	"#64748b",
] as const;
export type FactionColor = (typeof FACTION_COLORS)[number];

export const FACTION_TAG_MIN = 2;
export const FACTION_TAG_MAX = 5;
/** Upper-case letters and digits only (input is upper-cased first). */
export const FACTION_TAG_RE = /^[A-Z0-9]{2,5}$/u;

export const FACTION_NAME_MIN = 3;
export const FACTION_NAME_MAX = 32;
/**
 * Same character rule as player names (letters and digits), as words joined
 * by single spaces.
 */
export const FACTION_NAME_RE = /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/u;

export const FACTION_DESCRIPTION_MAX = 280;

/**
 * Tags nobody may take: staff-looking tags, the brand, and words used as
 * fixed paths under /factions.
 */
export const FACTION_RESERVED_TAGS: readonly string[] = [
	"ADMIN",
	"HYPE",
	"ME",
	"MOD",
	"MODS",
	"ROOT",
	"STAFF",
	"TITAN",
];

/** An invite or a join request lapses after this many days. */
export const FACTION_PENDING_DAYS = 14;
/** Open invites one faction may have at once. */
export const FACTION_MAX_OPEN_INVITES = 50;
/** Open join requests one player may have at once. */
export const FACTION_MAX_OPEN_REQUESTS = 5;

/* ------------------------------ permissions ------------------------------- */
// The single rule table: the server enforces it, the web only uses it to hide
// buttons. Staff tools (rename, disband) are separate routes with site roles.

/**
 * Faction actions gated by rank:
 * - edit: description, join mode, emblem, colour (owner)
 * - invite: send and revoke invites (officer, owner)
 * - requests: accept or decline join requests (officer, owner)
 * - promote: make a member officer or an officer member (owner)
 * - transfer: hand the faction to another member (owner)
 * - disband: delete the faction (owner)
 * - leave: leave the faction (officer, member; the owner transfers or disbands)
 */
export type FactionAction =
	| "disband"
	| "edit"
	| "invite"
	| "leave"
	| "promote"
	| "requests"
	| "transfer";

const ACTION_RANKS: Record<FactionAction, readonly FactionRank[]> = {
	disband: ["owner"],
	edit: ["owner"],
	invite: ["owner", "officer"],
	leave: ["officer", "member"],
	promote: ["owner"],
	requests: ["owner", "officer"],
	transfer: ["owner"],
};

/** May a member of `rank` (null: not a member) do `action` in their own faction? */
export const factionCan = (
	rank: FactionRank | null | undefined,
	action: FactionAction
): boolean => Boolean(rank && ACTION_RANKS[action].includes(rank));

/**
 * Kick rule: the owner kicks officers and members, an officer kicks plain
 * members only, nobody kicks the owner (and nobody kicks themselves: that is
 * `leave`, checked by the caller on ids).
 */
export const canKickRank = (
	actor: FactionRank | null | undefined,
	target: FactionRank
): boolean => {
	if (actor === "owner") {
		return target !== "owner";
	}
	if (actor === "officer") {
		return target === "member";
	}
	return false;
};

/** Upper-cased, trimmed tag as stored and used in URLs. */
export const normalizeFactionTag = (tag: string): string =>
	tag.trim().toUpperCase();

const SPACES_RE = /\s+/gu;

/** Name with runs of spaces collapsed, as stored. */
export const normalizeFactionName = (name: string): string =>
	name.trim().replace(SPACES_RE, " ");
