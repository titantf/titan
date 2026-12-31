/**
 * Markdown in, Markdown out: the rich editor keeps posts and forum threads
 * in the same text the server already stores and renders (GFM with single
 * newlines as line breaks, plus the forum's own tags, emotes and mentions).
 * One headless editor does the converting, so the browser editor and the
 * tests read and write exactly the same text.
 */

import {
	BaseBasicBlocksPlugin,
	BaseBasicMarksPlugin,
} from "@platejs/basic-nodes";
import { BaseCodeBlockPlugin } from "@platejs/code-block";
import { BaseIndentPlugin } from "@platejs/indent";
import { BaseLinkPlugin } from "@platejs/link";
import { BaseListPlugin } from "@platejs/list";
import { deserializeMd, MarkdownPlugin, serializeMd } from "@platejs/markdown";
import {
	createSlateEditor,
	createSlatePlugin,
	ElementApi,
	KEYS,
	type SlateEditor,
	type TElement,
	TextApi,
	type TText,
	type Value,
} from "platejs";
import remarkGfm from "remark-gfm";

import { BaseItemPlugin } from "./item-node";
import {
	BaseMentionPlugin,
	linksToMentions,
	mentionsToLinks,
} from "./mention-node";
import { BasePagePlugin } from "./page-node";
import { tidyValue } from "./tidy";

/** Blocks a list item can be: lists are indented blocks in Plate. */
export const LIST_TARGETS = [
	KEYS.p,
	KEYS.h1,
	KEYS.h2,
	KEYS.h3,
	KEYS.blockquote,
	KEYS.codeBlock,
];

/** Images from `![alt](url)`: a void block holding the link. */
export const BaseImagePlugin = createSlatePlugin({
	key: KEYS.img,
	node: { isElement: true, isVoid: true },
});

/** Lists as Markdown always wrote them here: `-` bullets, `---` rules. */
export const markdownOptions = {
	remarkPlugins: [remarkGfm],
	remarkStringifyOptions: {
		bullet: "-" as const,
		emphasis: "_" as const,
		fences: true,
		// Single newlines are line breaks on this site (`breaks: true`), so a
		// break is written as a plain newline, not a trailing backslash.
		handlers: { break: () => "\n" },
		rule: "-" as const,
		strong: "*" as const,
	},
};

export const basePlugins = [
	BaseBasicBlocksPlugin,
	BaseBasicMarksPlugin,
	BaseCodeBlockPlugin,
	BaseLinkPlugin,
	BaseImagePlugin,
	BaseMentionPlugin,
	BaseItemPlugin,
	BasePagePlugin,
	BaseIndentPlugin.configure({ inject: { targetPlugins: LIST_TARGETS } }),
	BaseListPlugin.configure({ inject: { targetPlugins: LIST_TARGETS } }),
	MarkdownPlugin.configure({ options: markdownOptions }),
];

let converter: SlateEditor | null = null;
const getConverter = () => {
	converter ??= createSlateEditor({ plugins: basePlugins });
	return converter;
};

export const emptyValue = (): Value => [
	{ children: [{ text: "" }], type: KEYS.p },
];

const CODE_SPLIT_RE = /(```[\s\S]*?```|`[^`\n]*`)/gu;

/** Applies `fn` to the parts of `markdown` that are not code. */
function outsideCode(markdown: string, fn: (text: string) => string): string {
	return markdown
		.split(CODE_SPLIT_RE)
		.map((part, index) => (index % 2 === 1 ? part : fn(part)))
		.join("");
}

/**
 * The server shows raw HTML as text, and players write `<3` and `a > b`.
 * Left alone, the Markdown reader takes `<3 and a >` for a tag and eats the
 * space, so every `<` that does not open a `<https://…>` link is escaped.
 */
const LONE_ANGLE_RE = /(?<!\\)<(?!https?:\/\/)/gu;

type Child = TElement | TText;

/** The forum's own closing tag, inside an address that ran into it. */
const ADDRESS_END_TAG_RE =
	/^((?:https?:\/\/|www\.)[^\s[]*)\[\/(?:center|color|spoiler|video)/iu;

/** A link the reader made of an address and the closing tag right after it. */
function tookEndTag(node: TElement): boolean {
	const [only] = node.children;
	if (node.type !== KEYS.link || node.children.length !== 1) {
		return false;
	}
	const address = TextApi.isText(only)
		? ADDRESS_END_TAG_RE.exec(only.text)?.[1]
		: undefined;
	return Boolean(address && String(node.url ?? "").includes(address));
}

const marksOf = ({ text: _text, ...marks }: TText) => JSON.stringify(marks);

/**
 * `[video]https://a.b[/video]`: the Markdown reader takes `[/video` for a part
 * of the address, and the box showed the tag as a link. Such an address is
 * plain text here, as it is when a player types it. It is stored the same.
 */
function withPlainTagged(children: Child[]): Child[] {
	const out: Child[] = [];
	let joins = false;
	for (const child of children) {
		const plain = ElementApi.isElement(child) && tookEndTag(child);
		const last = out.at(-1);
		for (const node of plain ? child.children : [child]) {
			if (ElementApi.isElement(node)) {
				out.push({ ...node, children: withPlainTagged(node.children) });
			} else if (
				(plain || joins) &&
				last &&
				TextApi.isText(last) &&
				marksOf(last) === marksOf(node)
			) {
				out[out.length - 1] = { ...last, text: last.text + node.text };
			} else {
				out.push(node);
			}
		}
		joins = plain;
	}
	return out;
}

/** The site's Markdown as editor content. Never empty: one paragraph at least. */
export function markdownToValue(markdown: string): Value {
	if (!markdown.trim()) {
		return emptyValue();
	}
	const safe = outsideCode(markdown, (text) =>
		text.replace(LONE_ANGLE_RE, "\\<")
	);
	// `withoutMdx`: no pass that tidies HTML tags (it rewrites `<3 and a >`).
	const value = withPlainTagged(
		deserializeMd(getConverter(), safe, { withoutMdx: true })
	) as Value;
	// Stored mentions (`@` + profile link), items and pages (`#` + link to the
	// page) become one piece each.
	return value.length > 0 ? linksToMentions(value) : emptyValue();
}

/**
 * Markdown escapes more than this site needs, and the server's own readers
 * (forum tags, mentions, emotes) look for the plain characters. These put
 * them back where the escape protects nothing.
 */
const TAG_ESCAPE_RE =
	/\\\[(?=\/?(?:color(?::[^\]\n]*)?|center|spoiler|video)\])/giu;
const MENTION_BRACKET_RE = /@\\\[/gu;
/** `\[word]` with no link after it is just `[word]`. */
const PLAIN_BRACKET_RE = /\\\[([^[\]\n]*\])(?![([:])/gu;
/** `@name\_`, `:emote\_:` and `https://a/b\_`: the underscore is part of the token. */
const MENTION_RE = /(^|[^A-Za-z0-9_\\])@((?:[A-Za-z0-9_]|\\_)+)/gmu;
const EMOTE_RE = /:(?:[A-Za-z0-9_]|\\_)+:/gu;
const URL_RE = /https?:\/\/\S+/giu;
const ESCAPED_UNDERSCORE_RE = /\\_/gu;
/**
 * `https\://a.b`, `www\.a.b` and `me\@a.b`: an address the editor has not made
 * a link yet, as nothing was typed after it. Without the backslash it links
 * itself once posted, like every other address.
 */
const ADDRESS_START_RE =
	/(?<=[ps])\\:(?=\/)|(?<=w)\\\.(?=[\w.-])|(?<=[\w+.-])\\@(?=[\w.-])/giu;
/** `?a=1\&b=2` in an address. `\&copy;` stays: it would be read as a sign. */
const ADDRESS_ESCAPE_RE = /\\(?:_|&(?![#\w]+;)|[*~](?=[\w/]))/gu;
/** The reader escapes every `<` again, so `\<` is only ever a plain `<`. */
const ESCAPED_ANGLE_RE = /\\</gu;
/** A space next to a line break is written as `&#x20;`. */
const SPACE_ENTITY_RE = /&#x20;/gu;
const TRAILING_SPACE_RE = /[ \t]+$/gmu;
const END_SPACE_RE = /\s+$/u;
const BLANK_LINES_RE = /\n{3,}/gu;
/** `www.titan.tf` and `me@titan.tf` link themselves: no need to spell it out. */
const WWW_LINK_RE = /\[(www\.[^\]\s]+)\]\(http:\/\/\1\)/giu;
const EMAIL_LINK_RE = /<([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/gu;
/** `5 \* 3`: a star with a space on both sides, after a word, starts nothing. */
const SPACED_STAR_RE = /(?<=[\p{L}\p{N}][ \t])\\\*(?=[ \t])/gu;
/** `\#1 server`: a `#` with no space after it is not a heading. */
const PLAIN_HASH_RE = /^\\#(?=[^\s#])/gmu;
/** `- \#[Hat](/items/…)`: an item or a page right after a list's bullet. */
const ITEM_HASH_RE = /\\#(?=\[)/gu;
/** `\~10 players`: one tilde alone in a paragraph cannot strike anything out. */
const PARAGRAPH_SPLIT_RE = /(\n{2,})/u;
const TILDE_RE = /~/gu;
const ESCAPED_TILDE_RE = /\\~/gu;
/**
 * Italics inside a word (`2*3*4`) cannot be written with `_`, so the writer
 * spells the neighbours as `&#x32;_3_&#x34;`. Stars say the same in plain text.
 */
const INTRAWORD_ITALIC_RE =
	/(?<!\\)(?:&#x([0-9A-F]+);)?_([^_\n]+)_(?:&#x([0-9A-F]+);)?/giu;

/** The first or last letter of those italics is spelled out the same way. */
const EDGE_ENTITY_RE = /^&#x([0-9A-F]+);|&#x([0-9A-F]+);$/giu;

const fromEntity = (hex: string | undefined) =>
	hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : "";

function plainTildes(text: string): string {
	return text
		.split(PARAGRAPH_SPLIT_RE)
		.map((part) =>
			(part.match(TILDE_RE)?.length ?? 0) === 1
				? part.replace(ESCAPED_TILDE_RE, "~")
				: part
		)
		.join("");
}

export function unescapeTokens(markdown: string): string {
	return outsideCode(markdown, (text) =>
		plainTildes(text)
			.replace(ADDRESS_START_RE, (match) => match.slice(1))
			.replace(TAG_ESCAPE_RE, "[")
			.replace(MENTION_BRACKET_RE, "@[")
			.replace(PLAIN_BRACKET_RE, "[$1")
			.replace(
				MENTION_RE,
				(_match, lead: string, name: string) =>
					`${lead}@${name.replace(ESCAPED_UNDERSCORE_RE, "_")}`
			)
			.replace(EMOTE_RE, (match) => match.replace(ESCAPED_UNDERSCORE_RE, "_"))
			.replace(URL_RE, (match) =>
				match.replace(ADDRESS_ESCAPE_RE, (escaped) => escaped.slice(1))
			)
			.replace(ESCAPED_ANGLE_RE, "<")
			.replace(WWW_LINK_RE, "$1")
			.replace(EMAIL_LINK_RE, "$1")
			.replace(
				INTRAWORD_ITALIC_RE,
				(
					match,
					before: string | undefined,
					inner: string,
					after: string | undefined
				) =>
					before || after
						? `${fromEntity(before)}*${inner.replace(EDGE_ENTITY_RE, (_edge, first?: string, last?: string) => fromEntity(first ?? last))}*${fromEntity(after)}`
						: match
			)
			.replace(SPACED_STAR_RE, "*")
			.replace(PLAIN_HASH_RE, "#")
			.replace(ITEM_HASH_RE, "#")
			.replace(SPACE_ENTITY_RE, " ")
			// Empty paragraphs add nothing once posted.
			.replace(BLANK_LINES_RE, "\n\n")
	);
}

/** Plate writes an empty paragraph as a zero-width space. */
const ZERO_WIDTH_RE = /\u200B/gu;

/** Editor content as the site's Markdown, trimmed at the end. */
export function valueToMarkdown(value: Value): string {
	// Zero-width spaces go first: an empty paragraph is then only blank lines.
	const markdown = serializeMd(getConverter(), {
		value: tidyValue(mentionsToLinks(value)),
	}).replace(ZERO_WIDTH_RE, "");
	return unescapeTokens(markdown)
		.replace(TRAILING_SPACE_RE, "")
		.replace(END_SPACE_RE, "");
}
