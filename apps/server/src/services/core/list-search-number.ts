// Numbers players and staff quote in a list search ("Ticket #1042", "Order
// #88"). The number is stored as a Number, so a text regex cannot see it: a
// word made of digits (with or without a leading "#") also matches a row
// whose number, written out, holds those digits ("10" finds #1042, as part
// of a word counts everywhere else too). `rowWordsFilter` of list-search.ts
// uses these for its `numberField`.

const NUMBER_WORD = /^#?(?<number>\d{1,18})$/u;

/** The digits of a word that can be part of a number ("#12" or "12"), else null. */
export function numberWord(word: string): string | null {
	return NUMBER_WORD.exec(word)?.[1] ?? null;
}

/** Mongo clause: the number in `field`, written out, holds `digits`. */
export const numberHolds = (field: string, digits: string) => ({
	$expr: {
		$regexMatch: {
			input: { $toString: { $ifNull: [`$${field}`, ""] } },
			regex: digits,
		},
	},
});
