/**
 * The guild name rule, shared by the server (`guildNameSchema`) and the web
 * create dialog. Zod-free so any client can import it.
 *
 * Owner rule: a guild name may not contain "Titan", "Official" or "Staff",
 * in any case, split by spaces or spelled with look-alike digits ("T1tan",
 * "0fficial", "Sta ff", "5taff"). "Moderator" is held back the same way, so
 * no guild can pose as the site's staff. "Admin" and "Hype" are refused only
 * as whole words: as substrings they would also refuse ordinary names such as
 * "Badminton Club" or "Hyperion".
 */
import { guildLookKey } from "./guild-keys";
import {
	GUILD_NAME_MAX,
	GUILD_NAME_MIN,
	GUILD_NAME_RE,
	GUILD_RESERVED_TAGS,
	normalizeGuildName,
	normalizeGuildTag,
} from "./guilds-limits";

const WHITESPACE_RUN_RE = /\s+/u;

/** Refused anywhere in the name, spaces ignored. */
export const GUILD_NAME_BANNED_STEMS = [
	"titan",
	"official",
	"staff",
	"moderator",
] as const;

/** Refused as a whole word (a trailing "s" included). */
export const GUILD_NAME_BANNED_WORDS = ["admin", "hype"] as const;

export const GUILD_NAME_BANNED_MESSAGE =
	"Guild names cannot contain Titan, Official, Staff, Moderator, Admin or Hype";

/** Digits that read as letters, and `l` folded into `i` like `1`. */
const LOOK_ALIKES: Readonly<Record<string, string>> = {
	"0": "o",
	"1": "i",
	"3": "e",
	"4": "a",
	"5": "s",
	"7": "t",
	"8": "b",
	"9": "g",
	l: "i",
};

/** Lower-case letters with look-alikes folded: what a reader sees. */
export const guildNameSkeleton = (text: string): string =>
	[...text.toLowerCase()].map((ch) => LOOK_ALIKES[ch] ?? ch).join("");

const STEMS = GUILD_NAME_BANNED_STEMS.map(guildNameSkeleton);
const WORDS = GUILD_NAME_BANNED_WORDS.map(guildNameSkeleton);

/** True when the name contains a word the owner reserved. */
export function hasBannedGuildWord(name: string): boolean {
	const words = guildNameSkeleton(name)
		.split(WHITESPACE_RUN_RE)
		.filter(Boolean);
	const joined = words.join("");
	if (STEMS.some((stem) => joined.includes(stem))) {
		return true;
	}
	return words.some((word) =>
		WORDS.some((banned) => word === banned || word === `${banned}s`)
	);
}

/** A tag as a reader sees it: look-alike letters and every digit swap folded. */
const tagSkeleton = (tag: string): string =>
	guildNameSkeleton(guildLookKey(tag));

const RESERVED_TAGS = new Set(GUILD_RESERVED_TAGS.map(tagSkeleton));
const TRAILING_DIGITS_RE = /\d+$/u;

/**
 * True when a tag is reserved or reads as a reserved one: "7ITAN", "ST4FF",
 * "D3V", or a reserved tag with a number behind it ("MOD1"). Tags show next to
 * player names, so none may pose as the site's staff.
 */
export function guildTagReserved(raw: string): boolean {
	const tag = normalizeGuildTag(raw);
	return (
		RESERVED_TAGS.has(tagSkeleton(tag)) ||
		RESERVED_TAGS.has(tagSkeleton(tag.replace(TRAILING_DIGITS_RE, ""))) ||
		hasBannedGuildWord(tag)
	);
}

/** Why a typed name cannot be used, or null when it can (after normalising). */
export function guildNameProblem(raw: string): string | null {
	const name = normalizeGuildName(raw);
	if (name.length < GUILD_NAME_MIN || name.length > GUILD_NAME_MAX) {
		return `Use ${GUILD_NAME_MIN} to ${GUILD_NAME_MAX} characters`;
	}
	if (!GUILD_NAME_RE.test(name)) {
		return "Letters, numbers and single spaces only";
	}
	if (hasBannedGuildWord(name)) {
		return GUILD_NAME_BANNED_MESSAGE;
	}
	return null;
}
