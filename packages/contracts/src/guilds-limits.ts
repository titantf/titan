// Guild rules shared by the server, the database models and the clients.
// No imports (zod-free, see zod-free.test.ts): client components read these
// constants without pulling a schema library into their bundle. Seats (the
// member cap) and every gameplay number live in ./guilds-rules.

/** Ranks, highest first. Exactly one owner per guild. */
export const GUILD_RANKS = ["owner", "officer", "member"] as const;
export type GuildRank = (typeof GUILD_RANKS)[number];

/**
 * What each rank is called wherever players see it (#1298): the site, guild
 * HQ, the guild log, invites, notifications, the API docs, the Discord bot
 * (the server sends this map with /bot/guild) and the game. Only the words;
 * the stored rank stays owner/officer/member. There is no trial rank.
 */
export const GUILD_RANK_LABELS: Readonly<Record<GuildRank, string>> = {
	member: "Member",
	officer: "Officer",
	owner: "Guildmaster",
};

/** open: anyone joins; request: officers accept requests; invite: invited players only. */
export const GUILD_JOIN_MODES = ["open", "request", "invite"] as const;
export type GuildJoinMode = (typeof GUILD_JOIN_MODES)[number];

export const GUILD_PENDING_KINDS = ["invite", "request"] as const;
export type GuildPendingKind = (typeof GUILD_PENDING_KINDS)[number];

/** Emblem keys; the web maps each to an icon. */
export const GUILD_EMBLEMS = [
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
export type GuildEmblem = (typeof GUILD_EMBLEMS)[number];

/** Fixed colour palette (hex); a guild picks one, nothing else is stored. */
export const GUILD_COLORS = [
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
export type GuildColor = (typeof GUILD_COLORS)[number];

const WHITE_INK = "#ffffff";
const DARK_INK = "#18181b";
/** WCAG's least contrast for a symbol. */
const SYMBOL_CONTRAST = 3;

/** How much light a colour gives, 0 black to 1 white (WCAG). */
function lightOf(hex: string): number {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
		const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
		return part <= 0.040_45 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The colour of a guild's symbol on the guild's colour: white, or near black
 * where white would be hard to see (yellow, orange, green and teal).
 */
export function guildInk(color: string): string {
	const onWhite = 1.05 / (lightOf(color) + 0.05);
	return onWhite < SYMBOL_CONTRAST ? DARK_INK : WHITE_INK;
}

export const GUILD_TAG_MIN = 2;
export const GUILD_TAG_MAX = 5;
/** Upper-case letters and digits only (input is upper-cased first). */
export const GUILD_TAG_RE = /^[A-Z0-9]{2,5}$/;

export const GUILD_NAME_MIN = 3;
export const GUILD_NAME_MAX = 32;
/**
 * Same character rule as player names (letters and digits), as words joined
 * by single spaces.
 */
export const GUILD_NAME_RE = /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;

export const GUILD_DESCRIPTION_MAX = 280;

/**
 * Tags nobody may take: staff-looking tags and their short forms, the brand,
 * Valve and its anti-cheat, and words used as fixed paths under /guilds.
 * Spellings with digits ("7ITAN", "D3V", "MOD1") are refused through
 * `guildTagReserved` in ./guild-names.
 */
export const GUILD_RESERVED_TAGS: readonly string[] = [
	"ADMIN",
	"ADMN",
	"DEV",
	"DEVS",
	"HYPE",
	"ME",
	"MOD",
	"MODS",
	"OFFIC",
	"OWNER",
	"ROOT",
	"STAF",
	"STAFF",
	"TF2",
	"TITAN",
	"TITN",
	"TTN",
	"VAC",
	"VALVE",
];

/** An invite or a join request lapses after this many days. */
export const GUILD_PENDING_DAYS = 14;
/** Open invites one guild may have at once. */
export const GUILD_MAX_OPEN_INVITES = 50;
/** Open join requests one player may have at once. */
export const GUILD_MAX_OPEN_REQUESTS = 5;

/* ------------------------------ invite abuse ------------------------------ */
// Owner rule (9 Dec): invites must not become a spam channel. Counted per
// sliding window over the invites actually sent (a repeat of an open invite
// is not a new one and costs nothing).

/** Length of the sliding window of the invite rate limits. */
export const GUILD_INVITE_WINDOW_MINUTES = 60;
/** New invites one officer or owner may send per window (all guilds). */
export const GUILD_INVITES_PER_INVITER = 20;
/** New invites one guild may send per window (all its officers together). */
export const GUILD_INVITES_PER_GUILD = 40;
/** Open invites one player may hold at once (from different guilds). */
export const GUILD_MAX_INVITES_PER_PLAYER = 10;
/** After a player declines a guild's invite, that guild waits this long to invite them again. */
export const GUILD_INVITE_DECLINE_COOLDOWN_DAYS = 7;

/**
 * A player's join request notifies a guild's officers once in this many
 * hours. Asking again sooner (after withdrawing, or after a decline) puts the
 * request back on their list without a new notification.
 */
export const GUILD_REQUEST_NOTIFY_HOURS = 24;

/* ------------------------------ permissions ------------------------------- */
// The single rule table: the server enforces it, the web only uses it to hide
// buttons. Staff tools (rename, disband) are separate routes with site roles.
// Seam for custom guild roles (a later, separate piece of work): the rank
// stays the one input of every check, so custom roles replace this table and
// `guildCan` without touching the callers.

/**
 * Guild actions gated by rank:
 * - contracts: pick the week's guild contracts and pin one (officer, owner)
 * - moderate: pin posts on the guild page and remove members' (officer, owner)
 * - post: write posts on the guild page (everyone in the guild)
 * - edit: description, join mode, emblem, colour (owner)
 * - invite: send and revoke invites (officer, owner)
 * - land: buy the guild's land in the farm world and plant on it (officer, owner)
 * - requests: accept or decline join requests (officer, owner)
 * - promote: make a member officer or an officer member (owner)
 * - transfer: hand the guild to another member (owner)
 * - disband: delete the guild (owner)
 * - pool: give away what is in the prize pool (officer, owner)
 * - events: plan, change and cancel the guild's own events (officer, owner)
 * - leave: leave the guild (officer, member; the owner transfers or disbands)
 */
export type GuildAction =
	| "contracts"
	| "disband"
	| "edit"
	| "events"
	| "invite"
	| "land"
	| "leave"
	| "moderate"
	| "pool"
	| "post"
	| "promote"
	| "requests"
	| "transfer";

const ACTION_RANKS: Record<GuildAction, readonly GuildRank[]> = {
	contracts: ["owner", "officer"],
	disband: ["owner"],
	edit: ["owner"],
	events: ["owner", "officer"],
	invite: ["owner", "officer"],
	land: ["owner", "officer"],
	leave: ["officer", "member"],
	moderate: ["owner", "officer"],
	pool: ["owner", "officer"],
	post: ["owner", "officer", "member"],
	promote: ["owner"],
	requests: ["owner", "officer"],
	transfer: ["owner"],
};

/** May a member of `rank` (null: not a member) do `action` in their own guild? */
export const guildCan = (
	rank: GuildRank | null | undefined,
	action: GuildAction
): boolean => Boolean(rank && ACTION_RANKS[action].includes(rank));

/**
 * Kick rule: the owner kicks officers and members, an officer kicks plain
 * members only, nobody kicks the owner (and nobody kicks themselves: that is
 * `leave`, checked by the caller on ids).
 */
export const canKickRank = (
	actor: GuildRank | null | undefined,
	target: GuildRank
): boolean => {
	if (actor === "owner") {
		return target !== "owner";
	}
	if (actor === "officer") {
		return target === "member";
	}
	return false;
};

/**
 * Characters that draw nothing: zero-width spaces and joiners, bidi and
 * other format controls, soft hyphen, variation selectors, control codes,
 * and the blank "letters" (Hangul fillers, braille blank) that pass as one.
 */
export const GUILD_INVISIBLE_RE =
	/[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}ᅟᅠ⠀ㅤﾠ]/gu;

const SPACES_RE = /\s+/gu;

/**
 * Compatibility forms folded (full-width "ＡＢ" is "AB"), invisible characters
 * dropped, runs of white space made one space, trimmed. Shared first step of
 * the stored tag and name and of the look-alike keys (./guild-keys).
 */
export const cleanGuildText = (text: string): string =>
	text
		.normalize("NFKC")
		.replace(SPACES_RE, " ")
		.replace(GUILD_INVISIBLE_RE, "")
		.replace(SPACES_RE, " ")
		.trim();

/** Upper-cased, trimmed tag as stored and used in URLs. */
export const normalizeGuildTag = (tag: string): string =>
	cleanGuildText(tag).toUpperCase();

/** Name with runs of spaces collapsed, as stored. */
export const normalizeGuildName = (name: string): string =>
	cleanGuildText(name);
