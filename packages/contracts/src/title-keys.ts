// Keys of the titles the site hands out by itself (#945). A title item that
// a role, a subscription or a result brings carries one of these in
// `StoreItem.titleKey` (unique), and services/titles/grants.ts hands it out
// and takes it back by key. Title items staff make for anything else (a shop
// title, a custom title) have no key.
//
// The registry is code, not data: a key that is not listed here, or does not
// match one of the patterns, is refused everywhere.
//
// Pure data and functions: web, native and the server import this file.

/** Longest key, dots included. */
export const TITLE_KEY_MAX_LENGTH = 64;

/** Keys of exactly one title each. */
export const FIXED_TITLE_KEYS = [
	"role.admin",
	"role.mod",
	"role.rank.recruit",
	"role.rank.warden",
	"role.rank.sentinel",
	"role.rank.marshal",
	"role.rank.overseer",
	"role.rank.paragon",
	"plus",
	"contributor",
	"event.host",
	"event.legend-slayer",
	"event.legend-of-titan",
	"sponsor",
	"card-designer",
	"hero",
	"youtube",
	"twitch",
] as const;
export type FixedTitleKey = (typeof FIXED_TITLE_KEYS)[number];

/**
 * Staff role titles. They mark staff, so they always show. The admin XP rank
 * titles ("role.rank.<rank>", contracts/admin-xp.ts) are not among them.
 */
export const ROLE_TITLE_KEYS = [
	"role.admin",
	"role.mod",
] as const satisfies readonly FixedTitleKey[];

/**
 * Titles that only say a role the symbol beside the name already says (#1502):
 * they are never drawn as words beside a name (site name-tags/worn-title.tsx).
 * By key, so a title a player named themselves is not one of them; neither are
 * the contributor levels above 1 and the admin ranks, which say more.
 */
export const ROLE_MARK_TITLE_KEYS = [
	...ROLE_TITLE_KEYS,
	"plus",
	"contributor",
] as const satisfies readonly FixedTitleKey[];

/** The part of a key before its first dot: "donor.3" is a donor title. */
export const TITLE_KEY_FAMILIES = [
	"role",
	"plus",
	"donor",
	"contributor",
	"event",
	"sponsor",
	"card-designer",
	"hero",
	"youtube",
	"twitch",
	"season",
	"leaderboard",
] as const;
export type TitleKeyFamily = (typeof TITLE_KEY_FAMILIES)[number];

/** Families whose keys are built from a pattern instead of listed. */
export const EARNED_TITLE_BOARDS = ["season", "leaderboard"] as const;
export type EarnedTitleBoard = (typeof EARNED_TITLE_BOARDS)[number];

/** One part of a built key: lower case letters and digits, "-" or ":" inside. */
const PART = "[a-z0-9](?:[a-z0-9:-]{0,30}[a-z0-9])?";
/** "donor.<level>" or "contributor.<level>": "donor.3", "contributor.2". */
const LEVEL_KEY = new RegExp(`^(?:donor|contributor)\\.${PART}$`);
/** "season.<id>[.<place>]" or "leaderboard.<board>[.<period>][.<place>]". */
const EARNED_KEY = new RegExp(`^(?:season|leaderboard)(?:\\.${PART}){1,3}$`);

const FIXED: ReadonlySet<string> = new Set(FIXED_TITLE_KEYS);
const ROLES: ReadonlySet<string> = new Set(ROLE_TITLE_KEYS);
const ROLE_MARKED: ReadonlySet<string> = new Set(ROLE_MARK_TITLE_KEYS);

/** Whether `key` is a title key of the registry. */
export function isTitleKey(key: string): boolean {
	if (key.length === 0 || key.length > TITLE_KEY_MAX_LENGTH) {
		return false;
	}
	return FIXED.has(key) || LEVEL_KEY.test(key) || EARNED_KEY.test(key);
}

/** The family of a registry key, or null when `key` is not one. */
export function titleKeyFamily(key: string): TitleKeyFamily | null {
	if (!isTitleKey(key)) {
		return null;
	}
	const family = key.split(".")[0] ?? "";
	return (TITLE_KEY_FAMILIES as readonly string[]).includes(family)
		? (family as TitleKeyFamily)
		: null;
}

/** Whether `key` is a staff role title (admin or mod). */
export const isRoleTitleKey = (key: string): boolean => ROLES.has(key);

/** Whether the title with `key` only repeats a role symbol (#1502). */
export const isRoleMarkTitleKey = (key: string | null | undefined): boolean =>
	typeof key === "string" && ROLE_MARKED.has(key);

/** `key` itself when it is a registry key; throws otherwise. */
export function assertTitleKey(key: string): string {
	if (!isTitleKey(key)) {
		throw new Error(`"${key}" is not a title key.`);
	}
	return key;
}

/** The key of the Titan+ title. */
export const PLUS_TITLE_KEY = "plus" satisfies FixedTitleKey;

/**
 * The animated looks a worn title can have (#1256). The Titan+ title
 * shimmers through the Titan+ gradient: on the site the moving name gradient
 * (web titles.css `.flair-name--titan-plus`), in game titan-hud's shimmer.
 */
export type TitleShimmer = "plus";

/** The shimmer of the title with key `key`; null for a plain title. */
export const titleShimmerOf = (
	key: string | null | undefined
): TitleShimmer | null => (key === PLUS_TITLE_KEY ? "plus" : null);

/** The key of a donor level's title: `donorTitleKey(3)` is "donor.3". */
export function donorTitleKey(level: number | string): string {
	return assertTitleKey(`donor.${String(level).trim().toLowerCase()}`);
}

/**
 * The key of a contributor level's title: `contributorTitleKey(3)` is
 * "contributor.3". Level 1 has none: it is the Contributor title itself.
 */
export function contributorTitleKey(level: number): string {
	return assertTitleKey(`contributor.${level}`);
}

/**
 * The key of a title earned on a board: `earnedTitleKey("season", "2026-s1",
 * "top1")` is "season.2026-s1.top1". One to three parts.
 */
export function earnedTitleKey(
	board: EarnedTitleBoard,
	...parts: readonly string[]
): string {
	const tail = parts.map((part) => part.trim().toLowerCase()).join(".");
	return assertTitleKey(`${board}.${tail}`);
}

const FIXED_LABELS: Record<FixedTitleKey, string> = {
	"card-designer": "Card designer (accepted application)",
	contributor: "Contributor",
	"event.host": "Event host",
	"event.legend-of-titan": "Beat all seven legends",
	"event.legend-slayer": "Helped beat a legend",
	hero: "Hero level",
	plus: "Titan+",
	"role.admin": "Admin role",
	"role.mod": "Moderator role",
	"role.rank.marshal": "Admin rank Marshal",
	"role.rank.overseer": "Admin rank Overseer",
	"role.rank.paragon": "Admin rank Paragon",
	"role.rank.recruit": "Admin rank Recruit",
	"role.rank.sentinel": "Admin rank Sentinel",
	"role.rank.warden": "Admin rank Warden",
	sponsor: "Sponsor",
	twitch: "Twitch level",
	youtube: "YouTube level",
};

/** What brings the title, for staff screens: "Admin role", "Donor 3"… */
export function titleKeyLabel(key: string): string | null {
	const family = titleKeyFamily(key);
	if (family === null) {
		return null;
	}
	if (FIXED.has(key)) {
		return FIXED_LABELS[key as FixedTitleKey];
	}
	const rest = key
		.slice(family.length + 1)
		.split(".")
		.join(" ");
	if (family === "donor") {
		return `Donor ${rest}`;
	}
	if (family === "contributor") {
		return `Contributor level ${rest}`;
	}
	return family === "season" ? `Season ${rest}` : `Leaderboard ${rest}`;
}
