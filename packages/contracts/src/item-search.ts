// The one rule of every item search (#1744), on the site, in the API and in
// the database. Item names carry colour codes ("#5773f1B#6073efl#6a74eea…"),
// one before each letter of a multi-colour name tag, so a search never looks
// at the stored name: it looks at `itemSearchText`, the words a reader sees.
//
// A search finds an item when every word of it is in that text, in any order
// and any case. The first word may sit anywhere in the text; a number after
// it only where a number starts, so "item 1" does not find "Item 21". A type
// name also finds the type's other name (#846: "Battle Cry", "Battle Call").
// A letter finds its accented forms and a straight quote the curly ones, both
// ways: "pinata" finds "Piñata", and a phone's "you’re" finds "You're".
//
// The rule is one pattern (`itemSearchPattern`): `itemSearchMatcher` tests it
// in memory and `itemSearchFilter` (@hype/db) sends the same one to MongoDB,
// against the stored `searchName`.
import { plainText } from "./colour-codes";
import { itemTypeSearchTexts } from "./item-type-names";
import { escapeRegex } from "./regex";

const SPACES = /\s+/;
const STARTS_WITH_DIGIT = /^\d/;
/** The functions of the Halloween spells (#1681). The Spell Caller is no spell. */
const SPELL_FUNCTION = /^Item_Spell(?!Caller$)/;

/**
 * What a search looks through: "QUALITY NAME" without colour codes, in upper
 * case. A Halloween spell is also found by those words: its name ("Exorcism")
 * has neither. `more` adds words the list also searches by, such as the type.
 */
export const itemSearchText = (
	item: {
		function?: string | null;
		name?: string | null;
		quality?: string | null;
	},
	...more: readonly string[]
): string =>
	[
		item.quality ?? "",
		plainText(item.name).trim(),
		...(SPELL_FUNCTION.test(item.function ?? "") ? ["Halloween Spell"] : []),
		...more,
	]
		.join(" ")
		.toUpperCase();

/** Characters a search takes for one another, in upper case as the text is. */
const SAME: readonly string[] = [
	"AÀÁÂÃÄÅĀĂĄ",
	"CÇĆĈĊČ",
	"DĎ",
	"EÈÉÊËĒĔĖĘĚ",
	"GĜĞĠĢ",
	"HĤ",
	"IÌÍÎÏĨĪĬĮİ",
	"JĴ",
	"KĶ",
	"LĹĻĽ",
	"NÑŃŅŇ",
	"OÒÓÔÕÖŌŎŐ",
	"RŔŖŘ",
	"SŚŜŞŠ",
	"TŢŤ",
	"UÙÚÛÜŨŪŬŮŰŲ",
	"WŴ",
	"YÝŶŸ",
	"ZŹŻŽ",
	"'’‘`´ʼ",
	'"“”„',
];
const SAME_AS = new Map(
	SAME.flatMap((all) => [...all].map((one) => [one, `[${all}]`] as const))
);

/** The pattern of one word: its own letters, with or without accents. */
const wordPattern = (word: string): string =>
	[...word].map((one) => SAME_AS.get(one) ?? escapeRegex(one)).join("");

const wordsOf = (text: string): string[] =>
	text.toUpperCase().split(SPACES).filter(Boolean);

/** Matches a text that holds every one of `words`. */
function everyWord(words: readonly string[]): string {
	const parts = words.map((word, i) =>
		i > 0 && STARTS_WITH_DIGIT.test(word)
			? `(?:^|\\D)${wordPattern(word)}`
			: wordPattern(word)
	);
	return parts.length > 1
		? `^${parts.map((part) => `(?=[\\s\\S]*${part})`).join("")}`
		: (parts[0] ?? "");
}

/**
 * The regular expression `search` is on an `itemSearchText`, or null for a
 * blank search. A name pasted with its codes finds the item too. A search
 * that is nothing but codes finds nothing: no text holds a code.
 */
export function itemSearchPattern(
	search: string | null | undefined
): string | null {
	const typed = (search ?? "").trim();
	if (!typed) {
		return null;
	}
	return itemTypeSearchTexts(plainText(typed).trim() || typed)
		.map((text) => everyWord(wordsOf(text)))
		.join("|");
}

/** Whether `search` finds an item, by its `itemSearchText`. Blank finds all. */
export function itemSearchMatcher(
	search: string | null | undefined
): (text: string) => boolean {
	const pattern = itemSearchPattern(search);
	if (pattern === null) {
		return () => true;
	}
	const found = new RegExp(pattern);
	return (text) => found.test(text);
}
