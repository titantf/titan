// Feed text to stored plain text. Every title and excerpt passes through
// here: all HTML is removed (scripts and styles with their content), entities
// are decoded once, invisible and direction-control characters go, spaces are
// tidied and the length is capped at a word boundary. The web draws the
// result as text, never as HTML.
import sanitizeHtml from "sanitize-html";

const BLOCK_TAG =
	/<\/?(?:p|div|br|hr|li|ul|ol|dl|dt|dd|h[1-6]|tr|td|th|table|blockquote|pre|section|article|header|footer|figure|figcaption)\b[^>]*>/giu;
const HAS_MARKUP = /<[a-zA-Z!/?][^>]*>/u;

/** Named HTML entities worth knowing in news text; others are dropped. */
const NAMED: Record<string, string> = {
	amp: "&",
	apos: "'",
	bull: "•",
	copy: "©",
	deg: "°",
	euro: "€",
	gt: ">",
	hellip: "…",
	laquo: "«",
	ldquo: "“",
	lsquo: "‘",
	lt: "<",
	mdash: "\u2014",
	middot: "·",
	nbsp: " ",
	ndash: "\u2013",
	pound: "£",
	quot: '"',
	raquo: "»",
	rdquo: "”",
	reg: "®",
	rsquo: "’",
	trade: "™",
	yen: "¥",
};

const ENTITY =
	/&(?<entity>#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z][a-zA-Z0-9]{0,31});/gu;

/** Decodes HTML entities once (an encoded `&amp;lt;` becomes `&lt;`, not `<`). */
export function decodeHtmlEntities(text: string): string {
	return text.replace(ENTITY, (_whole, ref: string) => {
		if (ref.startsWith("#")) {
			const code =
				ref[1] === "x" || ref[1] === "X"
					? Number.parseInt(ref.slice(2), 16)
					: Number.parseInt(ref.slice(1), 10);
			const valid =
				code > 0 && code <= 0x10_ff_ff && !(code >= 0xd8_00 && code <= 0xdf_ff);
			return valid ? String.fromCodePoint(code) : "";
		}
		return NAMED[ref.toLowerCase()] ?? "";
	});
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;
/** Zero-width and bidirectional controls: they can disguise text. */
const INVISIBLE =
	/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;
const SPACES = /\s+/gu;
const TRAILING = /[\s,;:.!?\-(]+$/u;
/** Drops a high surrogate left at the end by a cut inside a surrogate pair. */
const dropTrailingHighSurrogate = (s: string): string => {
	const last = s.charCodeAt(s.length - 1);
	return last >= 0xd8_00 && last <= 0xdb_ff ? s.slice(0, -1) : s;
};

export interface CleanText {
	/** The text was longer than `max` and was cut. */
	cut: boolean;
	/** The input carried HTML that was removed. */
	hadMarkup: boolean;
	text: string;
}

/** Cuts plain text to `max` characters at a word boundary, ending in an ellipsis. */
export function capText(
	text: string,
	max: number
): { text: string; cut: boolean } {
	if (text.length <= max) {
		return { cut: false, text };
	}
	const hard = dropTrailingHighSurrogate(text.slice(0, max - 1));
	const lastSpace = hard.lastIndexOf(" ");
	const body = lastSpace > max / 2 ? hard.slice(0, lastSpace) : hard;
	return { cut: true, text: `${body.replace(TRAILING, "")}…` };
}

/**
 * HTML (or plain text) from a feed to plain text of at most `max` characters.
 * `html` is the text as the XML reader gave it (XML entities decoded).
 */
export function feedTextToPlain(html: string, max: number): CleanText {
	const hadMarkup = HAS_MARKUP.test(html);
	const stripped = hadMarkup
		? sanitizeHtml(html.replace(BLOCK_TAG, " "), {
				allowedAttributes: {},
				allowedTags: [],
			})
		: html;
	const plain = decodeHtmlEntities(stripped)
		.normalize("NFC")
		.replace(CONTROL, " ")
		.replace(INVISIBLE, "")
		.replace(SPACES, " ")
		.trim();
	const capped = capText(plain, max);
	return { cut: capped.cut, hadMarkup, text: capped.text };
}

/** An http(s) address, normalised, or null. Relative links resolve against `base`. */
export function httpUrl(raw: string, base?: string): string | null {
	const value = raw.trim();
	if (!value) {
		return null;
	}
	try {
		const url = base ? new URL(value, base) : new URL(value);
		if (url.protocol !== "https:" && url.protocol !== "http:") {
			return null;
		}
		if (url.username || url.password) {
			return null;
		}
		return url.href.length <= 2000 ? url.href : null;
	} catch {
		return null;
	}
}
