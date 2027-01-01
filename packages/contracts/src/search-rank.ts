/**
 * How well a name fits what was typed, on one scale for every kind of result,
 * so the site search can put the best match first across its groups (#819):
 * pages, items, maps, players. Shared by the server (what it finds) and the
 * site and launcher (their own pages). No zod here: the site imports it.
 */

const MARKS_RE = /\p{M}+/gu;
const NOT_TEXT_RE = /[^\p{L}\p{N}]+/gu;

/** Letters of their own, with no accent to take off, as a plain keyboard types them. */
const PLAIN_LETTERS: Readonly<Record<string, string>> = {
	ß: "ss",
	æ: "ae",
	đ: "d",
	ł: "l",
	ø: "o",
	œ: "oe",
};
const OWN_LETTER_RE = /[ßæđłøœ]/g;

/** Case and accents ignored: "Michałek" reads "michalek". */
export const foldLetters = (text: string): string =>
	text
		.normalize("NFD")
		.replace(MARKS_RE, "")
		.toLowerCase()
		.replace(OWN_LETTER_RE, (letter) => PLAIN_LETTERS[letter] ?? letter);

/** Case, accents and punctuation ignored: "koth_Badwater" reads "koth badwater". */
export const foldText = (text: string): string =>
	foldLetters(text).replace(NOT_TEXT_RE, " ").trim();

/** What a match is worth, best first. */
export const MATCH = {
	exact: 100,
	/** The same but for a plural or a space: "contract", "name tag". */
	nearly: 97,
	/** Another word for it, typed whole ("changelog" for What's new). */
	keyword: 95,
	startsWithWords: 90,
	startsWith: 82,
	wholeWords: 76,
	wordStart: 68,
	everyWord: 60,
	contains: 50,
	/** One word in its name, the rest in its other words: "quarry coaltown". */
	spread: 48,
	/** The whole name, a letter or two off. */
	nameTypo: 46,
	/** One of its words, a letter or two off. */
	typo: 40,
	/** Only its text holds the words, not its name. */
	text: 20,
} as const;

/** The longest names lose this much, so a short one wins among equals. */
const LENGTH_MAX = 4;
/** Letters more than were typed that cost one point. */
const LENGTH_STEP = 8;
/** Below this a part of a word says little: "an" is in every other name. */
const CONTAINS_MIN = 3;
const SQUASHED_MIN = 4;
/** Part of a keyword counts for less than the same part of a name. */
const KEYWORD_PART_COST = 12;
const KEYWORD_TYPO_COST = 2;

const singular = (word: string) =>
	word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
		? word.slice(0, -1)
		: word;

/** Letters that may be wrong in a word of this length. */
const typosAllowed = (length: number) => {
	if (length < 4) {
		return 0;
	}
	return length < 8 ? 1 : 2;
};

/**
 * Whether `a` becomes `b` with at most `max` letters added, dropped, changed
 * or swapped with their neighbour.
 */
export function withinTypos(a: string, b: string, max: number): boolean {
	if (Math.abs(a.length - b.length) > max) {
		return false;
	}
	let before: number[] = [];
	let last = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i += 1) {
		const row = [i];
		for (let j = 1; j <= b.length; j += 1) {
			const same = a[i - 1] === b[j - 1];
			let cost = Math.min(
				(last[j] ?? 0) + 1,
				(row[j - 1] ?? 0) + 1,
				(last[j - 1] ?? 0) + (same ? 0 : 1)
			);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				cost = Math.min(cost, (before[j - 2] ?? 0) + 1);
			}
			row.push(cost);
		}
		if (Math.min(...row) > max) {
			return false;
		}
		before = last;
		last = row;
	}
	return (last[b.length] ?? 0) <= max;
}

/** A text made ready to compare: a long list is folded once, not per letter typed. */
interface Folded {
	/** `one` without its spaces: "Coin flips" and "Coinflip" read the same. */
	bare: string;
	/** Without the plural of any word: "contracts" reads "contract". */
	one: string;
	squashed: string;
	text: string;
	words: readonly string[];
}

function folded(raw: string): Folded {
	const text = foldText(raw);
	const words = text.split(" ");
	const single = words.map(singular);
	return {
		bare: single.join(""),
		one: single.join(" "),
		squashed: text.replaceAll(" ", ""),
		text,
		words,
	};
}

/** Every typed word is a word of the name, some of them a letter or two off. */
function typoMatch(typed: Folded, name: Folded): number {
	const fits = typed.words.every((word) => {
		const max = typosAllowed(word.length);
		return name.words.some(
			(w) =>
				w.startsWith(word) ||
				// The first letter is rarely the wrong one, and holding it still
				// keeps "chest" from finding "ghost".
				(max > 0 && w[0] === word[0] && withinTypos(word, w, max))
		);
	});
	if (!fits) {
		return 0;
	}
	return name.words.length === typed.words.length ? MATCH.nameTypo : MATCH.typo;
}

/** The whole name with a space too many or too few and a letter off: "batlepass". */
function spacingTypo({ bare }: Folded, name: Folded): number {
	const max = typosAllowed(bare.length);
	return max > 0 &&
		name.bare[0] === bare[0] &&
		withinTypos(bare, name.bare, max)
		? MATCH.nameTypo
		: 0;
}

const startsWord = ({ text }: Folded, word: string) =>
	` ${text}`.includes(` ${word}`);

/** Every typed word starts one of the name or of its other words, at least one of the name. */
function spreadMatch(typed: Folded, { keywords, name }: FoldedName): number {
	const words = typed.one.split(" ");
	const rest = words.filter((word) => !startsWord(name, word));
	return words.length > 1 &&
		rest.length < words.length &&
		rest.every((word) => keywords.some((other) => startsWord(other, word)))
		? MATCH.spread
		: 0;
}

function matchFolded(typed: Folded, name: Folded): number {
	if (!(typed.text && name.text)) {
		return 0;
	}
	if (name.text === typed.text) {
		return MATCH.exact;
	}
	if (name.bare === typed.bare || name.squashed === typed.squashed) {
		return MATCH.nearly;
	}
	if (name.one.startsWith(`${typed.one} `)) {
		return MATCH.startsWithWords;
	}
	if (name.text.startsWith(typed.text)) {
		return MATCH.startsWith;
	}
	if (` ${name.one} `.includes(` ${typed.one} `)) {
		return MATCH.wholeWords;
	}
	const spaced = ` ${name.text}`;
	if (spaced.includes(` ${typed.text}`)) {
		return MATCH.wordStart;
	}
	const { words } = typed;
	if (words.length > 1 && words.every((w) => spaced.includes(` ${w}`))) {
		return MATCH.everyWord;
	}
	if (
		(typed.text.length >= CONTAINS_MIN &&
			words.every((w) => name.text.includes(w))) ||
		(typed.squashed.length >= SQUASHED_MIN &&
			name.squashed.includes(typed.squashed))
	) {
		return MATCH.contains;
	}
	return typoMatch(typed, name) || spacingTypo(typed, name);
}

/** A name and its other words, folded once for a list searched many times. */
export interface FoldedName {
	keywords: readonly Folded[];
	name: Folded;
}

export const foldName = (
	name: string,
	keywords: readonly string[] = []
): FoldedName => ({ keywords: keywords.map(folded), name: folded(name) });

function scoreOf(typed: Folded, row: FoldedName): number {
	const { keywords, name } = row;
	const byName = matchFolded(typed, name);
	const longer = Math.min(
		LENGTH_MAX,
		Math.max(0, name.text.length - typed.text.length) / LENGTH_STEP
	);
	let best = byName > 0 && byName < MATCH.nearly ? byName - longer : byName;
	for (const keyword of keywords) {
		const score = matchFolded(typed, keyword);
		if (score >= MATCH.nearly) {
			best = Math.max(best, MATCH.keyword);
		} else if (score > 0) {
			best = Math.max(
				best,
				score - (score > MATCH.nameTypo ? KEYWORD_PART_COST : KEYWORD_TYPO_COST)
			);
		}
	}
	return best < MATCH.spread ? Math.max(best, spreadMatch(typed, row)) : best;
}

/**
 * How well a name fits the words typed: 0 when it does not, up to 100 for the
 * name itself. `keywords` are other words for the same thing; one typed whole
 * counts almost like the name.
 */
export const matchScore = (
	typed: string,
	name: string,
	keywords: readonly string[] = []
): number => scoreOf(folded(typed), foldName(name, keywords));

/** The rows that fit, best first; equal ones keep their order. */
export function rankByName<T>(
	rows: readonly T[],
	typed: string,
	of: (row: T) => FoldedName,
	limit = rows.length
): { row: T; score: number }[] {
	const wanted = folded(typed);
	return rows
		.flatMap((row) => {
			const score = scoreOf(wanted, of(row));
			return score > 0 ? [{ row, score }] : [];
		})
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}

/** The best score in a group; a result without one counts as a text match. */
export const bestScore = (items: readonly { score?: number }[]): number =>
	items.reduce((best, item) => Math.max(best, item.score ?? MATCH.text), 0);

/** Groups with their best match first; equal ones keep their order. */
export const bestGroupsFirst = <
	G extends { items: readonly { score?: number }[] },
>(
	groups: readonly G[]
): G[] => [...groups].sort((a, b) => bestScore(b.items) - bestScore(a.items));
