/**
 * Look-alike keys of guild tags and names (owner rule, 9 Dec): two guilds
 * may not have tags, or names, that read the same. The server stores the key
 * of each (`Guild.tagLookKey`, `Guild.nameLookKey`) under a unique index, so
 * "T0P" and "TOP", "Bl1nd" and "Blind", or a Cyrillic "АВС" and "ABC" cannot
 * both exist.
 *
 * The key: compatibility forms folded (NFKC), invisible characters dropped,
 * white space collapsed, Greek and Cyrillic capitals that look Latin mapped
 * first (a capital "Н" reads as "H", its small "н" does not read as "h"
 * the same way), then case folded, accents and other combining marks
 * stripped, the remaining Greek / Cyrillic look-alikes and the confusable
 * digits and letters (0/O, 1/l/I, 5/S, 2/Z, 8/B, "rn"/"m", "vv"/"w") mapped.
 * Zod-free so a client can show the same answer.
 */
import { cleanGuildText } from "./guilds-limits";

/** Greek and Cyrillic capitals drawn like a Latin capital (before case folding). */
const CAPITALS: Readonly<Record<string, string>> = {
	// Greek
	Α: "A",
	Β: "B",
	Ε: "E",
	Ζ: "Z",
	Η: "H",
	Ι: "I",
	Κ: "K",
	Μ: "M",
	Ν: "N",
	Ο: "O",
	Ρ: "P",
	Τ: "T",
	Υ: "Y",
	Χ: "X",
	// Cyrillic
	Ѕ: "S",
	І: "I",
	Ј: "J",
	А: "A",
	В: "B",
	Е: "E",
	К: "K",
	М: "M",
	Н: "H",
	О: "O",
	Р: "P",
	С: "C",
	Т: "T",
	У: "Y",
	Х: "X",
	Ү: "Y",
	Ӏ: "I",
	Ԁ: "D",
};

/** Small letters (after case folding) drawn like a Latin small letter or digit. */
const SMALL: Readonly<Record<string, string>> = {
	// Greek
	α: "a",
	β: "b",
	γ: "y",
	ε: "e",
	ι: "i",
	κ: "k",
	ν: "v",
	ο: "o",
	ρ: "p",
	τ: "t",
	υ: "u",
	χ: "x",
	ω: "w",
	ϲ: "c",
	// Cyrillic
	а: "a",
	в: "b",
	е: "e",
	к: "k",
	м: "m",
	н: "h",
	о: "o",
	р: "p",
	с: "c",
	т: "t",
	у: "y",
	х: "x",
	ь: "b",
	ѕ: "s",
	і: "i",
	ј: "j",
	ү: "y",
	һ: "h",
	ӏ: "i",
	ԁ: "d",
	ԛ: "q",
	ԝ: "w",
	// Latin look-alikes NFKC keeps
	ɑ: "a",
	ɡ: "g",
	ɩ: "i",
	ʏ: "y",
	// Digits and letters that read as each other (l and I fold into i with 1)
	"0": "o",
	"1": "i",
	"2": "z",
	"5": "s",
	"8": "b",
	l: "i",
	"|": "i",
};

/** Letter pairs that read as one letter. */
const PAIRS: readonly [RegExp, string][] = [
	[/rn/gu, "m"],
	[/vv/gu, "w"],
];

const MARKS_RE = /\p{M}/gu;
const SPACES_RE = / +/gu;

const mapEach = (text: string, table: Readonly<Record<string, string>>) =>
	Array.from(text, (ch) => table[ch] ?? ch).join("");

/**
 * The look-alike key of a guild tag or name. Empty when nothing visible is
 * left (an invisible-only tag): such a value is never accepted.
 */
export function guildLookKey(text: string): string {
	const capitals = mapEach(cleanGuildText(text), CAPITALS);
	// Upper then lower: "ß" becomes "ss", final sigma a plain sigma.
	const folded = capitals
		.toUpperCase()
		.toLowerCase()
		.normalize("NFD")
		.replace(MARKS_RE, "");
	let key = mapEach(folded.normalize("NFC"), SMALL);
	for (const [pair, letter] of PAIRS) {
		key = key.replace(pair, letter);
	}
	return key.replace(SPACES_RE, " ").trim();
}

/** Do two tags (or two names) read the same? */
export const guildLooksSame = (a: string, b: string): boolean =>
	guildLookKey(a) === guildLookKey(b);
