/**
 * Plain text of server-sanitized HTML (a post's `html`) for places that
 * cannot show markup: a card, a search result or the meta description of a
 * post page. Block elements become spaces, entities are decoded, and a spoiler's content is
 * replaced by "(spoiler)" so link previews never leak it.
 */

const TOKEN_RE = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/gu;
/** The spoiler of either formatter (`fm-` is the forum's). */
const SPOILER_ATTR_RE = /\bclass="(?:fm-)?spoiler"/u;
const ENTITY_RE = /&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/giu;
const SPACE_RE = /\s+/gu;

const NAMED: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	nbsp: " ",
	quot: '"',
};

const BLOCK_TAGS = new Set([
	"blockquote",
	"br",
	"div",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"hr",
	"li",
	"p",
	"pre",
	"td",
	"th",
	"tr",
]);

const MAX_CODE_POINT = 0x10_ff_ff;

function decodeEntity(all: string, body: string): string {
	const lower = body.toLowerCase();
	if (lower.startsWith("#")) {
		const code = lower.startsWith("#x")
			? Number.parseInt(lower.slice(2), 16)
			: Number.parseInt(lower.slice(1), 10);
		return code > 0 && code <= MAX_CODE_POINT
			? String.fromCodePoint(code)
			: all;
	}
	return NAMED[lower] ?? all;
}

export const decodeEntities = (text: string): string =>
	text.replace(ENTITY_RE, decodeEntity);

/** Walk state: the text so far and the spoiler being skipped, if any. */
interface Walk {
	out: string;
	/** Open elements named `spoilerTag` inside the spoiler (0 = not in one). */
	spoilerDepth: number;
	/** Element of the current spoiler: `span` inline, `div` for a block. */
	spoilerTag: string;
}

/** A tag inside a spoiler: only its own element's nesting matters. */
function tagInSpoiler(
	walk: Walk,
	name: string,
	closing: boolean,
	mask: string
) {
	if (name !== walk.spoilerTag) {
		return;
	}
	walk.spoilerDepth += closing ? -1 : 1;
	if (walk.spoilerDepth === 0) {
		walk.out += name === "div" ? ` ${mask} ` : mask;
	}
}

/** A tag outside spoilers: a spoiler starts, or a block reads as a space. */
function tagOutside(walk: Walk, name: string, closing: boolean, attrs: string) {
	if (
		(name === "span" || name === "div") &&
		!closing &&
		SPOILER_ATTR_RE.test(attrs)
	) {
		walk.spoilerDepth = 1;
		walk.spoilerTag = name;
	} else if (BLOCK_TAGS.has(name)) {
		walk.out += " ";
	}
}

/** `html` as one line of plain text, spoilers masked. */
export function htmlToPlainText(html: string, spoilerMask = "(spoiler)") {
	const walk: Walk = { out: "", spoilerDepth: 0, spoilerTag: "span" };
	for (const [, closing, tag, attrs, text] of html.matchAll(TOKEN_RE)) {
		if (text !== undefined) {
			walk.out += walk.spoilerDepth === 0 ? decodeEntities(text) : "";
			continue;
		}
		const name = (tag ?? "").toLowerCase();
		if (walk.spoilerDepth > 0) {
			tagInSpoiler(walk, name, Boolean(closing), spoilerMask);
		} else {
			tagOutside(walk, name, Boolean(closing), attrs ?? "");
		}
	}
	return walk.out.replace(SPACE_RE, " ").trim();
}
