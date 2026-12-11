/**
 * `[spoiler]` markup of the rich-text formatter (./format.ts). A spoiler is
 * a keyboard-reachable toggle button: the web client blurs it until it is
 * clicked or activated with Enter / Space, then flips `aria-expanded` and
 * drops the label so screen readers read the hidden text.
 *
 * A spoiler on one line renders inline (`<span class="spoiler">`, the inline
 * extension in ./format.ts). One that spans lines and starts and ends a line
 * of its own renders as a block (`<div class="spoiler">`, below), so
 * paragraphs, lists and videos inside it stay hidden too.
 */
import type { TokenizerAndRendererExtension, Tokens } from "marked";
import type sanitizeHtml from "sanitize-html";

/** Accessible name of a hidden spoiler (the web client removes it on reveal). */
export const SPOILER_LABEL = "Spoiler, press to reveal";

/** Attributes a `<span>` or `<div>` may keep after sanitizing. */
export const SPOILER_ATTRIBUTES = [
	"class",
	"role",
	"tabindex",
	"aria-expanded",
	"aria-label",
];

/**
 * Sanitizer transform for spans and divs. A spoiler gets its button
 * attributes (always the hidden state, whatever the input said); every other
 * element keeps only its class.
 */
export const spoilerTag: sanitizeHtml.Transformer = (tagName, attribs) => {
	if (attribs.class === "spoiler") {
		return {
			attribs: {
				"aria-expanded": "false",
				"aria-label": SPOILER_LABEL,
				class: "spoiler",
				role: "button",
				tabindex: "0",
			},
			tagName,
		};
	}
	const kept: sanitizeHtml.Attributes = {};
	if (attribs.class !== undefined) {
		kept.class = attribs.class;
	}
	return { attribs: kept, tagName };
};

/**
 * `[spoiler]` at the start of a line, content without another spoiler tag,
 * `[/spoiler]` at the end of a line (group 1 = the content).
 */
const BLOCK_RE =
	/^\[spoiler\](?<content>(?:(?!\[\/?spoiler\])[\s\S])+?)\[\/spoiler\][ \t]*(?:\n|$)/iu;
const LINE_START_RE = /(?:^|\n)\[spoiler\]/giu;

/** Content of a block spoiler at the start of `src` (it must span lines). */
function blockContent(src: string): { content: string; raw: string } | null {
	const match = BLOCK_RE.exec(src);
	const content = match?.[1];
	if (!(match && content?.includes("\n"))) {
		return null;
	}
	return { content: content.trim(), raw: match[0] };
}

/**
 * Where the next block spoiler starts in `src`. Only a line start where the
 * whole block matches, so a paragraph is never cut before an inline spoiler.
 */
const nextBlockStart = (src: string): number | undefined =>
	Array.from(
		src.matchAll(LINE_START_RE),
		(match) => match.index + (match[0].startsWith("\n") ? 1 : 0)
	).find((at) => blockContent(src.slice(at)) !== null);

/** Block-level `[spoiler]…[/spoiler]` over several lines or paragraphs. */
export const spoilerBlock: TokenizerAndRendererExtension = {
	level: "block",
	name: "spoilerBlock",
	renderer(token) {
		return `<div class="spoiler">${this.parser.parse((token as Tokens.Generic).tokens ?? [])}</div>`;
	},
	start: nextBlockStart,
	tokenizer(src) {
		const block = blockContent(src);
		return block
			? {
					raw: block.raw,
					tokens: this.lexer.blockTokens(block.content),
					type: "spoilerBlock",
				}
			: undefined;
	},
};
