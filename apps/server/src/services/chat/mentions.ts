// Who an "@name" in a chat line means (titantf/titan#1568). The rules are the
// game's own (titan-chat/mentions.sp), so a line means the same players in
// game, on the other servers and on the website: a whole name wins, spaces and
// symbols included (the longest if several fit); else the most whole words, at
// least two characters, that are part of the names of exactly one player. A
// name that fits several players stays plain text.
//
// The server decides once, when the line is stored, and keeps the player's
// SteamID64 with it: no client ever works out a player from a name.
import { CHAT_MENTION_MAX } from "@hype/contracts/chat";
import { isSteamId64 } from "@hype/contracts/mentions";

import type { MentionDirectory } from "../core/mention-links";

/** A player as an @mention finds them. */
export interface MentionPerson {
	/** In-game name, titan.tf name and handle, as far as known. */
	names: readonly string[];
	steamId: string;
}

/** Players asked together; an earlier group wins over a later one. */
export interface MentionGroup {
	/** Only whole names count (a handle, a player picked from the @ list). */
	exact?: boolean;
	people: readonly MentionPerson[];
}

/** A mention as `chat_messages.mentions` stores it. */
export interface StoredMention {
	/** Characters of the message it takes, "@" included. */
	length: number;
	/** The player's own game server tells them ("X has mentioned you."). */
	notify?: boolean | null;
	/** Place of the "@" in the message. */
	start: number;
	/** "" after the player deleted their account. */
	steamId: string;
}

interface Match {
	/** Characters of the name as typed. */
	length: number;
	steamId: string;
}

/** Longest typed name looked at (names in game are at most 32 characters). */
const NAME_MAX = 64;
const WORD_RE = /[A-Za-z0-9_]/u;
const SPACE_RE = /\s/u;
/** Marks after a name that belong to the sentence ("@ryu," and "@ryu!"). */
const CLOSING_MARKS = ",.!?:;)";
/** Shorter handles are too often just words ("@me"). */
const HANDLE_MIN = 3;
const DIGITS_RE = /^\d+$/u;

/** Letters of every alphabet count, as in the plugin (any byte above 127). */
const isWordChar = (char: string | undefined): boolean =>
	char !== undefined && (char > "\u007f" || WORD_RE.test(char));

const startsWithName = (text: string, name: string): boolean =>
	name !== "" &&
	text.slice(0, name.length).toLowerCase() === name.toLowerCase() &&
	!isWordChar(text[name.length]);

/** The longest whole name `text` starts with; null when two players have it. */
function wholeName(
	text: string,
	people: readonly MentionPerson[]
): Match | null | undefined {
	let length = 0;
	let holders = new Set<string>();
	for (const { names, steamId } of people) {
		for (const name of names) {
			if (name.length < length || !startsWithName(text, name)) {
				continue;
			}
			if (name.length > length) {
				({ length } = name);
				holders = new Set();
			}
			holders.add(steamId);
		}
	}
	const [steamId] = holders;
	if (steamId === undefined) {
		return undefined;
	}
	return holders.size === 1 ? { length, steamId } : null;
}

/** Where each whole word of `text` ends, the first word first. */
function wordEnds(text: string): number[] {
	const ends: number[] = [];
	for (let i = 1; i <= Math.min(text.length, NAME_MAX); i += 1) {
		const next = text[i];
		const before = text[i - 1] as string;
		if (!SPACE_RE.test(before) && (next === undefined || SPACE_RE.test(next))) {
			ends.push(i);
		}
	}
	return ends;
}

function trimMarks(part: string): string {
	let end = part.length;
	while (end > 1 && CLOSING_MARKS.includes(part[end - 1] as string)) {
		end -= 1;
	}
	return part.slice(0, end);
}

/** The most whole words that are part of the names of exactly one player. */
function partOfName(
	text: string,
	people: readonly MentionPerson[]
): Match | null | undefined {
	let found: Match | undefined;
	let several = false;
	for (const end of wordEnds(text)) {
		const part = trimMarks(text.slice(0, end));
		const needle = part.toLowerCase();
		const holders = new Set(
			people
				.filter((p) => p.names.some((n) => n.toLowerCase().includes(needle)))
				.map((p) => p.steamId)
		);
		const [steamId] = holders;
		if (steamId === undefined) {
			break;
		}
		if (holders.size > 1) {
			several = true;
		} else if (part.length >= 2) {
			found = { length: part.length, steamId };
		}
	}
	return found ?? (several ? null : undefined);
}

/**
 * Who `text` (what follows an "@") names among `people`: the match, null when
 * it fits several players, undefined when it fits nobody.
 */
export function matchMention(
	text: string,
	{ exact, people }: MentionGroup
): Match | null | undefined {
	if (text === "" || SPACE_RE.test(text[0] as string)) {
		return undefined;
	}
	const whole = wholeName(text, people);
	if (whole !== undefined || exact) {
		return whole;
	}
	return partOfName(text, people);
}

/** The first group with an answer decides, also when it is "several". */
function matchInGroups(
	text: string,
	groups: readonly MentionGroup[]
): Match | null {
	for (const group of groups) {
		const match = matchMention(text, group);
		if (match !== undefined) {
			return match;
		}
	}
	return null;
}

/** Every mention of `message`, in order, at most CHAT_MENTION_MAX. */
export function findMentions(
	message: string,
	groups: readonly MentionGroup[]
): StoredMention[] {
	const found: StoredMention[] = [];
	let start = message.indexOf("@");
	while (start !== -1 && found.length < CHAT_MENTION_MAX) {
		let next = start + 1;
		// An "@" inside a word is an address, not a mention.
		if (!isWordChar(message[start - 1])) {
			const match = matchInGroups(message.slice(next), groups);
			if (match) {
				const length = match.length + 1;
				found.push({ length, start, steamId: match.steamId });
				next = start + length;
			}
		}
		start = message.indexOf("@", next);
	}
	return found;
}

/**
 * Handles and SteamID64s typed in full, as `lookupMentions` found them. They
 * belong to one player for certain, online or not.
 */
export const handleGroup = (directory: MentionDirectory): MentionGroup => ({
	exact: true,
	people: [...directory.handles]
		.filter(
			([handle]) =>
				isSteamId64(handle) ||
				(handle.length >= HANDLE_MIN && !DIGITS_RE.test(handle))
		)
		.map(([handle, target]) => ({
			names: [handle],
			steamId: target.steamId,
		})),
});
