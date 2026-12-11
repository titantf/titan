// Player text and numbers as the bot shows them, in messages and on cards.

/**
 * Characters that change how the text around them is drawn without showing
 * themselves: bidirectional controls (a right-to-left override can make a name
 * read as another one) and invisible fillers. The zero width joiner and
 * non-joiner stay: emoji sequences and several scripts need them.
 */
const INVISIBLE_RE =
	/[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;
export const NAME_MAX = 32;
const COUNTRY_CODE = /^[A-Za-z]{2}$/u;

/** A player name on one line: no direction overrides or fillers, at most NAME_MAX characters. */
export function cleanName(name: string): string {
	const flat = name.replace(INVISIBLE_RE, "").replace(/\s+/gu, " ").trim();
	return flat.length > NAME_MAX ? `${flat.slice(0, NAME_MAX - 1)}…` : flat;
}

// Whole numbers only: country XP is a sum of averages and arrives with decimals.
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** A whole number with thousands separators; a missing value is 0. */
export const num = (n: number | undefined) => whole.format(n ?? 0);

/** A two-letter country code in lower case, or null when it is not one. */
export const countryCode = (code: string | null | undefined) =>
	code && COUNTRY_CODE.test(code) ? code.toLowerCase() : null;
