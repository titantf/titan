// Text and colour rules for the text-carrying item types (item-effects.ts):
// the readable colour check and its quick-pick palette, plain text checks
// and the blocklist of staff or system imitation. One copy for everyone: the
// server validates item functions and players' own text with it, the web
// shows the same limits, and `bun run game:gen-sp` writes the palette and the
// blocklist into include/titan/item-effects.inc for the plugins.
//
// No imports: client components and the SourcePawn generator read this file.

/**
 * Quick picks for an item text (all readable on the dark TF2 chat and HUD).
 * Any other colour that passes `itemTextColor` is fine too.
 */
export const ITEM_TEXT_PALETTE = [
	{ hex: "#FFFFFF", name: "White" },
	{ hex: "#C8CBC2", name: "Silver" },
	{ hex: "#FF4040", name: "Crimson" },
	{ hex: "#FF7F50", name: "Coral" },
	{ hex: "#FFA600", name: "Orange" },
	{ hex: "#FFD700", name: "Gold" },
	{ hex: "#E0DA66", name: "Lemon" },
	{ hex: "#64E765", name: "Lime" },
	{ hex: "#3EB489", name: "Mint" },
	{ hex: "#40E0D0", name: "Teal" },
	{ hex: "#4BDEFF", name: "Sky" },
	{ hex: "#4169E1", name: "Royal" },
	{ hex: "#8A45EE", name: "Violet" },
	{ hex: "#D32CE6", name: "Orchid" },
	{ hex: "#EF4293", name: "Pink" },
	{ hex: "#FF8FB1", name: "Rose" },
] as const;

/** TF2's chat box as players see it: the HUD's see-through black on a map. */
export const ITEM_TEXT_BACKGROUND = "#1A1612";
/** The lowest contrast against that box an item text may have. */
export const ITEM_TEXT_MIN_CONTRAST = 3;

const HEX_COLOR = /^#[0-9A-F]{6}$/;

/** One sRGB channel (0 to 255) in linear light. */
function linear(value: number): number {
	const c = value / 255;
	return value <= 10 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of `#RRGGBB`. */
function luminance(hex: string): number {
	const at = (i: number) => linear(Number.parseInt(hex.slice(i, i + 2), 16));
	return 0.2126 * at(1) + 0.7152 * at(3) + 0.0722 * at(5);
}

/** Contrast ratio of two `#RRGGBB` colours, 1 to 21. */
export function textContrast(a: string, b: string): number {
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * `#RRGGBB` as stored (upper case) when it reads on the game's chat box
 * (contrast of at least ITEM_TEXT_MIN_CONTRAST), else null. Any colour of
 * the full picker may be used; only ones too dark to read are refused.
 */
export function itemTextColor(value: string): string | null {
	const hex = value.trim().toUpperCase();
	if (!HEX_COLOR.test(hex)) {
		return null;
	}
	return textContrast(hex, ITEM_TEXT_BACKGROUND) >= ITEM_TEXT_MIN_CONTRAST
		? hex
		: null;
}

/**
 * Words that may not appear as a whole word (after folding look-alike letters
 * and digits): a player text must never read like staff, the server or a
 * system message.
 */
export const BLOCKED_WORDS = [
	"admin",
	"admins",
	"announcement",
	"banned",
	"console",
	"dev",
	"devs",
	"gm",
	"helper",
	"kicked",
	"mod",
	"mods",
	"owner",
	"root",
	"sm",
	"staff",
	"support",
	"system",
	"vac",
	"valve",
] as const;

/**
 * Fragments refused anywhere in the text once spaces, dots and symbols are
 * removed ("A d m i n", "t.i.t.a.n.t.f", "discord.gg/x" are caught).
 */
export const BLOCKED_FRAGMENTS = [
	"admin",
	"anticheat",
	"developer",
	"discordgg",
	"http",
	"moderat",
	"official",
	"sourcemod",
	"staff",
	"titantf",
	"www",
] as const;

/** Look-alike letters from other scripts and leetspeak digits, folded to a-z. */
const FOLD: Record<string, string> = {
	"0": "o",
	"1": "i",
	"3": "e",
	"4": "a",
	"5": "s",
	"7": "t",
	"8": "b",
	"@": "a",
	$: "s",
	"!": "i",
	"|": "l",
	а: "a",
	е: "e",
	о: "o",
	р: "p",
	с: "c",
	у: "y",
	х: "x",
	і: "i",
	ј: "j",
	ѕ: "s",
	ԁ: "d",
	м: "m",
	н: "h",
	т: "t",
	в: "b",
	к: "k",
	ɑ: "a",
	α: "a",
	ε: "e",
	ι: "i",
	κ: "k",
	ν: "v",
	ο: "o",
	ρ: "p",
	τ: "t",
	υ: "u",
	ı: "i",
};

/** Lower case, compatibility forms folded (NFKC), look-alikes mapped to a-z. */
export function foldForBlocklist(text: string): string {
	const lower = text.normalize("NFKC").toLowerCase();
	let out = "";
	for (const ch of lower) {
		out += FOLD[ch] ?? ch;
	}
	// Accents off ("ádmín" is "admin").
	return out.normalize("NFD").replace(/\p{M}+/gu, "");
}

const WORD_SPLIT_RE = /[^a-z]+/;
const NOT_LETTER_RE = /[^a-z]+/g;
/** "example.com", "foo.tf": a web address in any form. */
const DOMAIN_RE =
	/\b[a-z0-9-]{2,}\s*[.,]\s*(com|net|org|tf|gg|io|xyz|ru|me|co|uk|de)\b/;

/** The first blocked word or fragment the text contains, or null. */
export function blockedTerm(text: string): string | null {
	const folded = foldForBlocklist(text);
	// A lower case L stands in for an I ("AdmlN") as often as the other way.
	for (const variant of [folded, folded.replaceAll("l", "i")]) {
		const words = new Set(variant.split(WORD_SPLIT_RE).filter(Boolean));
		const word = BLOCKED_WORDS.find((w) => words.has(w));
		if (word) {
			return word;
		}
		const squashed = variant.replace(NOT_LETTER_RE, "");
		const fragment = BLOCKED_FRAGMENTS.find((f) => squashed.includes(f));
		if (fragment) {
			return fragment;
		}
	}
	const domain = DOMAIN_RE.exec(folded);
	return domain ? domain[0] : null;
}

/* ------------------------------- plain text ------------------------------- */

/**
 * Characters a plain item text may not hold: control characters (chat colour
 * bytes are \x01-\x08), invisible and direction-changing marks, and markup
 * (`<b>`, `{red}`, `\#RRGGBB` colour escapes, `%s` format specifiers).
 */
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
	[0x00_00, 0x00_1f],
	[0x00_7f, 0x00_9f],
	[0x00_ad, 0x00_ad],
	[0x06_1c, 0x06_1c],
	[0x18_0e, 0x18_0e],
	[0x20_0b, 0x20_0f],
	[0x20_28, 0x20_2e],
	[0x20_60, 0x20_6f],
	[0xfe_ff, 0xfe_ff],
	[0xff_f9, 0xff_fb],
];

/** Whether the text holds a control, invisible or direction-changing character. */
export function hasControlCharacter(text: string): boolean {
	for (const ch of text) {
		const cp = ch.codePointAt(0) ?? 0;
		if (INVISIBLE_RANGES.some(([from, to]) => cp >= from && cp <= to)) {
			return true;
		}
	}
	return false;
}
const MARKUP_RE = /[<>{}\\%`]/;
/** Three or more combining marks in a row ("Zalgo" text). */
const MARK_RUN_RE = /\p{M}{3,}/u;
const SPACES_RE = /\s{2,}/;

export type PlainTextProblem =
	"empty" | "too-long" | "control" | "markup" | "spacing" | "marks" | "blocked";

export interface PlainTextRules {
	/** Placeholders like `{name}` allowed in the text (removed before the markup check). */
	allowPlaceholders?: readonly string[];
	maxLength: number;
	minLength?: number;
}

/** Length in characters as people count them (code points, not UTF-16 units). */
export const textLength = (text: string): number => Array.from(text).length;

/** Canonical form of a text before it is checked or stored (NFC, trimmed). */
export const normalizeItemText = (text: string): string =>
	text.normalize("NFC").trim();

/** The first problem of a plain item text, or null when it may be shown. */
export function plainTextProblem(
	text: string,
	rules: PlainTextRules
): PlainTextProblem | null {
	if (text.length === 0 || text.trim().length === 0) {
		return "empty";
	}
	if (textLength(text) < (rules.minLength ?? 1)) {
		return "empty";
	}
	if (textLength(text) > rules.maxLength) {
		return "too-long";
	}
	if (hasControlCharacter(text)) {
		return "control";
	}
	let bare = text;
	for (const placeholder of rules.allowPlaceholders ?? []) {
		bare = bare.replaceAll(`{${placeholder}}`, " ");
	}
	if (MARKUP_RE.test(bare)) {
		return "markup";
	}
	if (text !== text.trim() || SPACES_RE.test(text)) {
		return "spacing";
	}
	if (MARK_RUN_RE.test(text)) {
		return "marks";
	}
	return blockedTerm(bare) ? "blocked" : null;
}

/** What a player reads for each problem. */
export const PLAIN_TEXT_MESSAGES: Record<PlainTextProblem, string> = {
	blocked:
		"This text reads like staff, the server or an advert. Choose other words.",
	control: "Remove invisible or control characters.",
	empty: "Write some text first.",
	marks: "Too many stacked accent marks.",
	markup: "Plain text only: no < > { } \\ % or ` characters.",
	spacing: "No spaces at the start or end, and no double spaces.",
	"too-long": "The text is too long.",
};
