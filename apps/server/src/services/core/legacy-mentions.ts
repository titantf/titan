/**
 * @mentions in text imported from the old titan.tf site. Players typed the
 * names they saw, spaces and all ("@home invasion"), or the old editor wrote
 * a numeric user id ("@4821"). The importer kept every player's old name on
 * the profile, so a mention is matched against real profiles: legacy id,
 * SteamID64, username (case-insensitive) or display name, the longest match
 * after the `@` first. A mention nobody matches stays text.
 *
 * Resolution is one batch per page of posts (`resolveLegacyMentions`), the
 * render step is sync (`linkLegacyMentions`) and writes a Markdown link that
 * the renderer parses and sanitizes like any other.
 */
import { ProfileModel } from "@hype/db";

export interface LegacyMention {
	name: string;
	steamId: string;
}

/** Resolved mentions by lower-cased, single-spaced mention text. */
export type LegacyMentions = ReadonlyMap<string, LegacyMention>;

export const NO_LEGACY_MENTIONS: LegacyMentions = new Map();

const CODE_SPLIT_RE = /(```[\s\S]*?```|`[^`\n]*`)/;
/** An `@` that starts a mention: not inside a word, URL path, link label or code. */
const AT_RE = /(^|[^A-Za-z0-9_/[`@\\])@(?=[^\s@])/g;
/** A word of a mention: it ends at white space or another `@`. */
const WORD_RE = /[^\s@]+/g;
const SPACES_RE = /\s+/g;
const TRAILING_PUNCT_RE = /[.,!?;:)\]}'"]+$/;
const LEGACY_ID_RE = /^\d{1,10}$/;
const STEAM_ID_RE = /^\d{17}$/;
const MD_LABEL_RE = /[[\]\\*_`<>]/g;

/** Steam caps names at 32 characters; a mention is at most this many words. */
const MAX_NAME = 32;
const MAX_WORDS = 4;
/**
 * Mentions resolved per batch, and name spellings looked up. A page of forum
 * comments holds dozens of mentions with up to 40 spellings each: caps that
 * cut a page short leave its last mentions as raw text.
 */
const MAX_MENTIONS = 300;
const MAX_NAME_LOOKUPS = 6000;
const MAX_PROFILES = 600;

interface Candidate {
	/** Lower-cased, single-spaced: the map key. */
	key: string;
	/** Characters of the source text after the `@`. */
	length: number;
	/** The source text, single-spaced, as typed. */
	text: string;
}

const keyOf = (text: string) => text.replace(SPACES_RE, " ").toLowerCase();

/** What could be the mention after the `@` at `from - 1`, longest first. */
function candidatesAt(text: string, from: number): Candidate[] {
	const line = text.slice(from, from + MAX_NAME * 2).split("\n", 1)[0] ?? "";
	const found: Candidate[] = [];
	let words = 0;
	for (const word of line.matchAll(WORD_RE)) {
		words += 1;
		const source = line.slice(0, word.index + word[0].length);
		if (source.length > MAX_NAME || words > MAX_WORDS) {
			break;
		}
		const typed = source.replace(SPACES_RE, " ");
		found.push({ key: keyOf(source), length: source.length, text: typed });
		const bare = source.replace(TRAILING_PUNCT_RE, "");
		if (bare && bare !== source) {
			found.push({
				key: keyOf(bare),
				length: bare.length,
				text: bare.replace(SPACES_RE, " "),
			});
		}
	}
	return found.sort((a, b) => b.length - a.length);
}

/** Each `@` outside code with its candidates, in order. */
function* mentionsIn(
	text: string
): Generator<{ at: number; candidates: Candidate[]; part: string }> {
	const parts = text.split(CODE_SPLIT_RE);
	for (let i = 0; i < parts.length; i += 2) {
		const part = parts[i] ?? "";
		for (const m of part.matchAll(AT_RE)) {
			const at = m.index + (m[1]?.length ?? 0);
			yield { at, candidates: candidatesAt(part, at + 1), part };
		}
	}
}

const capitalise = (word: string) =>
	word.charAt(0).toUpperCase() + word.slice(1);

/** Spellings of a display name worth an exact (indexed) lookup. */
const nameSpellings = (text: string) => [
	text,
	text.toLowerCase(),
	capitalise(text),
	text.split(" ").map(capitalise).join(" "),
	text.toLowerCase().split(" ").map(capitalise).join(" "),
];

interface ProfileHit {
	legacyId?: number | null;
	name?: string | null;
	steamId: string;
	username?: string | null;
}

const toMention = (p: ProfileHit): LegacyMention => ({
	name: p.name || p.username || p.steamId,
	steamId: p.steamId,
});

/** What the mentions of a batch of texts could be, for the profile lookup. */
export interface MentionLookups {
	/** Every candidate's map key. */
	keys: Set<string>;
	legacyIds: Set<number>;
	/** Display-name spellings to look up exactly (indexed). */
	names: Set<string>;
	steamIds: Set<string>;
}

/** Add one mention candidate's key and name spellings to the lookups. */
function addCandidate(
	found: MentionLookups,
	c: { key: string; text: string }
): void {
	if (LEGACY_ID_RE.test(c.key)) {
		found.legacyIds.add(Number(c.key));
	} else if (STEAM_ID_RE.test(c.key)) {
		found.steamIds.add(c.key);
	}
	found.keys.add(c.key);
	for (const spelling of nameSpellings(c.text)) {
		if (found.names.size < MAX_NAME_LOOKUPS) {
			found.names.add(spelling);
		}
	}
}

/** Collect the lookups for the first mentions of `texts`. */
export function mentionLookups(texts: readonly string[]): MentionLookups {
	const found: MentionLookups = {
		keys: new Set(),
		legacyIds: new Set(),
		names: new Set(),
		steamIds: new Set(),
	};
	let count = 0;
	for (const text of texts) {
		for (const { candidates } of mentionsIn(text)) {
			count += 1;
			if (count > MAX_MENTIONS) {
				return found;
			}
			for (const c of candidates) {
				addCandidate(found, c);
			}
		}
	}
	return found;
}

/**
 * Resolve the mentions of a batch of legacy texts (two indexed queries).
 * Display names match as typed or in common capitalisations; when several
 * players share a name, the one with the most XP wins. A username beats a
 * display name.
 */
export async function resolveLegacyMentions(
	texts: readonly string[]
): Promise<LegacyMentions> {
	const { keys, legacyIds, names, steamIds } = mentionLookups(texts);
	if (keys.size === 0) {
		return NO_LEGACY_MENTIONS;
	}
	const select = { legacyId: 1, name: 1, score: 1, steamId: 1, username: 1 };
	const [byIdOrName, byUsername] = await Promise.all([
		ProfileModel.find({
			$or: [
				...(legacyIds.size ? [{ legacyId: { $in: [...legacyIds] } }] : []),
				...(steamIds.size ? [{ steamId: { $in: [...steamIds] } }] : []),
				{ name: { $in: [...names] } },
			],
		})
			.select(select)
			.sort({ score: -1 })
			.limit(MAX_PROFILES)
			.lean<ProfileHit[]>(),
		ProfileModel.find({ username: { $in: [...keys] } })
			.collation({ locale: "en", strength: 2 })
			.select(select)
			.limit(MAX_PROFILES)
			.lean<ProfileHit[]>(),
	]);
	const map = new Map<string, LegacyMention>();
	const add = (key: string, p: ProfileHit, override: boolean) => {
		if (keys.has(key) && (override || !map.has(key))) {
			map.set(key, toMention(p));
		}
	};
	for (const p of byIdOrName) {
		if (p.name) {
			add(keyOf(p.name), p, false);
		}
	}
	for (const p of byIdOrName) {
		if (typeof p.legacyId === "number") {
			add(String(p.legacyId), p, true);
		}
		add(p.steamId, p, true);
	}
	for (const p of byUsername) {
		if (p.username) {
			add(p.username.toLowerCase(), p, true);
		}
	}
	return map;
}

/**
 * Replace each resolved mention with a Markdown link to the profile
 * (`href(steamId)`), labelled with the player's name. Code is left alone.
 */
export function linkLegacyMentions(
	text: string,
	mentions: LegacyMentions,
	href: (steamId: string) => string
): string {
	if (mentions.size === 0) {
		return text;
	}
	return text
		.split(CODE_SPLIT_RE)
		.map((part, i) => (i % 2 === 1 ? part : linkPart(part, mentions, href)))
		.join("");
}

function linkPart(
	part: string,
	mentions: LegacyMentions,
	href: (steamId: string) => string
): string {
	let out = "";
	let last = 0;
	for (const { at, candidates } of mentionsIn(part)) {
		if (at < last) {
			continue;
		}
		for (const c of candidates) {
			const hit = mentions.get(c.key);
			if (hit && STEAM_ID_RE.test(hit.steamId)) {
				const label = hit.name.replace(MD_LABEL_RE, "\\$&");
				out += `${part.slice(last, at)}[@${label}](${href(hit.steamId)})`;
				last = at + 1 + c.length;
				break;
			}
		}
	}
	return out + part.slice(last);
}
