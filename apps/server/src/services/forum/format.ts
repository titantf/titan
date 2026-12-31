// Forum markup → safe HTML (legacy preview_format.php + client-side marked()).
//
// Supports the legacy editor hotbar (load_markdown.php) on top of Markdown:
//   [color: red|green|orange|blue|dark|light]..[/color], [center]..[/center],
//   [spoiler]..[/spoiler], [video]<youtube url>[/video], `!thread <id>`,
//   `!item <id>`, `:emote:` and `@<user>` mentions.
// Rendering: custom tokens → Markdown, foundation `renderMarkdown` (escapes raw
// HTML + allow-list sanitizer), custom bracket tags → allow-listed spans /
// youtube-nocookie iframes, then a second allow-list pass (defence in depth).
//
// Threads and comments imported from the old site (`{ legacy: true }`) first
// lose leftover `\n` / `\"` escapes and HTML entities, get their old tags
// paired and spelled the way this renderer reads them ([quote],
// [spoiler=Title], [color=red] …, core/legacy-markup.ts), lose codes of emotes
// that are gone (core/legacy-emotes.ts), and link @mentions of old names,
// spaces included (core/legacy-mentions.ts).
import { htmlToPlainText } from "@hype/contracts/html-text";
import { cleanLegacyText } from "@hype/db/lib/legacy-content";
import sanitizeHtml from "sanitize-html";

import {
	BASE_ALLOWED_TAGS,
	BASE_SANITIZE_POLICY,
	linkAttributes,
	renderMarkdown,
} from "../../lib/sanitize";
import { usableEmoteImage } from "../core/emote-image";
import {
	ITEM_DATA_ATTRIBUTES,
	type ItemDirectory,
	itemAttributes,
	linkItems,
	lookupItems,
	NO_ITEMS,
} from "../core/item-links";
import { replaceGoneEmotes } from "../core/legacy-emotes";
import {
	type LegacyItemNames,
	lookupLegacyItemNames,
	NO_LEGACY_ITEM_NAMES,
	numberLegacyItems,
} from "../core/legacy-items";
import { normalizeLegacyMarkup } from "../core/legacy-markup";
import {
	type LegacyMentions,
	linkLegacyMentions,
	NO_LEGACY_MENTIONS,
	resolveLegacyMentions,
} from "../core/legacy-mentions";
import {
	linkMentions,
	lookupMentions,
	MENTION_DATA_ATTRIBUTES,
	type MentionDirectory,
	mentionAttributes,
	NO_MENTIONS,
} from "../core/mention-links";
import { pageAttributes } from "../core/page-links";
import { type EmoteLite, findEmotesByNames } from "./emotes";

export interface RenderContext {
	emotes: Map<string, EmoteLite>;
	/** The items legacy text names in words (#1429). */
	itemNames?: LegacyItemNames;
	/** The items the texts name, drawn as cards (#1429). */
	items?: ItemDirectory;
	/** @mentions in legacy text, by mention text (names may hold spaces). */
	legacyMentions?: LegacyMentions;
	/** The players new text mentions (#770), under their current names. */
	mentions?: MentionDirectory;
}

export interface RenderOptions {
	/** Who wrote it: a private item shows as a card in its owner's text. */
	authorId?: unknown;
	/** Text imported from the old site (a `legacyId` row). */
	legacy?: boolean;
}

export const EMPTY_RENDER_CONTEXT: RenderContext = {
	emotes: new Map(),
	mentions: NO_MENTIONS,
};

const CODE_SPLIT = /(```[\s\S]*?```|`[^`\n]*`)/g;
const EMOTE_RE = /:([A-Za-z0-9_]{1,32}):/g;
const THREAD_EMBED_RE = /!thread ([A-Za-z0-9]{1,24})/g;
const ITEM_EMBED_RE = /!item ([A-Za-z0-9]{1,24})/g;
const REPLY_TOKEN_RE = /(^|[^a-z0-9_])!reply ([0-9a-f]{1,24})\s?/i;
const COLORS = ["red", "green", "orange", "blue", "dark", "light"] as const;
const COLOR_OPEN = new RegExp(
	`\\[color:\\s*(${COLORS.join("|")})\\s*\\]`,
	"gi"
);
const VIDEO_RE =
	/\[video\]\s*(?:<a[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>|([^\s<[]+))\s*\[\/video\]/gi;
const YOUTUBE_RE =
	/(?:youtube\.com\/(?:watch\?(?:[^"\s]*?&(?:amp;)?)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i;
const URL_RE = /https?:\/\/\S+/g;
/** `[video]url[/video]`: GFM autolinking would swallow the closing tag into the URL. */
const VIDEO_SOURCE_RE = /\[video\]\s*(https?:\/\/[^\s<>[\]]+)\s*\[\/video\]/gi;

/** A tag pair in the rendered HTML, with no other tag of its kind inside. */
const TAG_PAIRS = ["color", "center", "spoiler"].map(
	(tag) =>
		new RegExp(
			`(\\[${tag}(?::[^\\]\\n]*)?\\])((?:(?!\\[/?${tag}\\b)[\\s\\S])*)(\\[/${tag}\\])`,
			"gi"
		)
);
/** Where one block ends and the next one starts. */
const BLOCK_EDGE_RE =
	/(?:<\/?(?:p|li|ul|ol|h[1-6]|hr|pre|blockquote|table|thead|tbody|tr|td|th)\b[^>]*>\s*)+/gi;

/** Apply `fn` to the parts of `md` that are not inline/fenced code. */
function mapOutsideCode(md: string, fn: (text: string) => string): string {
	return md
		.split(CODE_SPLIT)
		.map((part, i) => (i % 2 === 1 ? part : fn(part)))
		.join("");
}

/**
 * Parse a legacy `!reply <id>` prefix (exactly one occurrence, like
 * thread_comment.php) → `{ replyTo, content }` with the token stripped.
 */
export function extractReplyToken(content: string): {
	content: string;
	replyTo: string | null;
} {
	const all = content.match(new RegExp(REPLY_TOKEN_RE.source, "gi"));
	if (all?.length !== 1) {
		return { content, replyTo: null };
	}
	const match = REPLY_TOKEN_RE.exec(content);
	if (!match) {
		return { content, replyTo: null };
	}
	return {
		content: content.replace(match[0], match[1] ?? "").trim(),
		replyTo: match[2] ?? null,
	};
}

function emoteNames(md: string): string[] {
	const names = new Set<string>();
	mapOutsideCode(md, (text) => {
		for (const m of text.matchAll(EMOTE_RE)) {
			if (m[1]) {
				names.add(m[1]);
			}
		}
		return text;
	});
	return [...names];
}

/**
 * Batch-resolve emotes + mentions + items of a set of messages (one query each).
 * `legacySources` are the messages among them imported from the old site,
 * whose mentions may name players with spaces.
 */
export async function buildRenderContext(
	sources: string[],
	legacySources: string[] = []
): Promise<RenderContext> {
	const joined = sources.join("\n");
	// Legacy text links its mentions from `legacyMentions` alone.
	const old = new Set(legacySources);
	const current = sources.filter((s) => !old.has(s) && s.includes("@"));
	const itemNames = await lookupLegacyItemNames(
		legacySources.map(cleanLegacyText)
	);
	const [emotes, mentions, legacyMentions, items] = await Promise.all([
		findEmotesByNames(emoteNames(joined)),
		current.length > 0 ? lookupMentions(current) : NO_MENTIONS,
		legacySources.length > 0
			? resolveLegacyMentions(legacySources.map(cleanLegacyText))
			: NO_LEGACY_MENTIONS,
		lookupItems(
			sources.map((s) =>
				old.has(s) ? numberLegacyItems(cleanLegacyText(s), itemNames) : s
			)
		),
	]);
	return { emotes, itemNames, items, legacyMentions, mentions };
}

/** Legacy text in this renderer's dialect, its mentions linked. */
function legacyMarkup(
	md: string,
	ctx: RenderContext,
	authorId: unknown
): string {
	const text = replaceGoneEmotes(
		normalizeLegacyMarkup(
			numberLegacyItems(
				cleanLegacyText(md.replace(/\r/g, "")),
				ctx.itemNames ?? NO_LEGACY_ITEM_NAMES
			),
			"forum"
		),
		(name) => usableEmoteImage(ctx.emotes.get(name)?.image) !== null
	);
	return linkLegacyMentions(
		linkItems(text, ctx.items ?? NO_ITEMS, authorId),
		ctx.legacyMentions ?? NO_LEGACY_MENTIONS,
		(steamId) => `/profiles/${steamId}`
	);
}

const forumProfileHref = (steamId: string) => `/profiles/${steamId}`;

function preprocess(
	md: string,
	ctx: RenderContext,
	{ authorId, legacy }: RenderOptions
): string {
	// Legacy mentions were linked by legacyMarkup.
	const linked = legacy
		? md
		: linkMentions(
				linkItems(md, ctx.items ?? NO_ITEMS, authorId),
				ctx.mentions ?? NO_MENTIONS,
				forumProfileHref
			);
	return mapOutsideCode(linked.replace(/\r/g, ""), (text) =>
		text
			.replace(VIDEO_SOURCE_RE, (_m, url: string) => `[video]<${url}>[/video]`)
			.replace(
				THREAD_EMBED_RE,
				(_m, id: string) => `[Thread #${id}](/forum/thread/${id})`
			)
			.replace(
				ITEM_EMBED_RE,
				(_m, id: string) => `[Item #${id}](/inventory?item=${id})`
			)
			.replace(EMOTE_RE, (m, name: string) => {
				const image = usableEmoteImage(ctx.emotes.get(name)?.image);
				return image ? `![:${name}:](${encodeURI(image)})` : m;
			})
	);
}

function videoEmbed(_m: string, href?: string, raw?: string): string {
	const url = (href ?? raw ?? "").replace(/&amp;/g, "&");
	const id = YOUTUBE_RE.exec(url)?.[1];
	if (!id) {
		return href ? `<a href="${href}">${href}</a>` : "";
	}
	return `<iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
}

/**
 * A tag around several paragraphs or list items: each gets a pair of its own.
 * A span ends with its paragraph, so the rest of a spoiler was shown.
 */
const pairPerBlock = (html: string): string =>
	TAG_PAIRS.reduce(
		(out, pair) =>
			out.replace(pair, (_m, open: string, body: string, close: string) => {
				const each = body.replace(
					BLOCK_EDGE_RE,
					(edge) => `${close}${edge}${open}`
				);
				return `${open}${each}${close}`.replaceAll(`${open}${close}`, "");
			}),
		html
	);

function postprocess(html: string): string {
	return pairPerBlock(html)
		.replace(
			COLOR_OPEN,
			(_m, c: string) => `<span class="fm-color-${c.toLowerCase()}">`
		)
		.replace(/\[\/color\]/gi, "</span>")
		.replace(/\[center\]/gi, '<span class="fm-center">')
		.replace(/\[\/center\]/gi, "</span>")
		.replace(/\[spoiler\]/gi, '<span class="fm-spoiler">')
		.replace(/\[\/spoiler\]/gi, "</span>")
		.replace(VIDEO_RE, videoEmbed)
		.replace(
			/<img ([^>]*?)alt="(:[A-Za-z0-9_]+:)"/g,
			'<img class="fm-emote" $1alt="$2"'
		);
}

const FORUM_SANITIZE: sanitizeHtml.IOptions = {
	...BASE_SANITIZE_POLICY,
	allowedAttributes: {
		a: [
			"href",
			"title",
			"rel",
			"target",
			"class",
			...ITEM_DATA_ATTRIBUTES,
			...MENTION_DATA_ATTRIBUTES,
		],
		code: ["class"],
		iframe: ["src", "title", "allow", "allowfullscreen", "loading"],
		img: ["src", "alt", "title", "width", "height", "loading", "class"],
		input: ["type", "checked", "disabled"],
		span: ["class"],
		td: ["align"],
		th: ["align"],
	},
	allowedClasses: {
		a: ["item-card", "mention", "page-mention"],
		code: [/^language-[\w-]+$/],
		img: ["fm-emote"],
		span: [
			/^fm-(?:center|spoiler|color-(?:red|green|orange|blue|dark|light))$/,
		],
	},
	allowedIframeHostnames: ["www.youtube-nocookie.com"],
	allowedSchemesByTag: { iframe: ["https"], img: ["https"] },
	allowedTags: [...BASE_ALLOWED_TAGS, "input", "span", "iframe"],
	allowIframeRelativeUrls: false,
	transformTags: {
		a: (tagName, attribs) => ({
			attribs: pageAttributes(
				itemAttributes(mentionAttributes(linkAttributes(attribs)))
			),
			tagName,
		}),
	},
};

/** Render forum markup to sanitized HTML (safe for dangerouslySetInnerHTML). */
export function renderForumMarkdown(
	md: string,
	ctx: RenderContext = EMPTY_RENDER_CONTEXT,
	options: RenderOptions = {}
): string {
	const legacy = options.legacy === true;
	const source = legacy ? legacyMarkup(md, ctx, options.authorId) : md;
	return sanitizeHtml(
		postprocess(renderMarkdown(preprocess(source, ctx, options))),
		FORUM_SANITIZE
	);
}

/** Source read for an excerpt: enough for a card, however long the thread. */
const EXCERPT_SOURCE_MAX = 4000;

/**
 * Plain text of a thread for its card: the rendered post without its markup,
 * so mentions read as names and no tag, code or entity is left. Emotes,
 * videos, addresses and '#' are dropped (as the old cards did) and spoilers
 * stay hidden. It is text, not HTML: escape it for an HTML or RSS sink.
 */
export function forumExcerpt(
	md: string,
	max = 300,
	ctx: RenderContext = EMPTY_RENDER_CONTEXT,
	options: RenderOptions = {}
): string {
	const html = renderForumMarkdown(
		md.slice(0, EXCERPT_SOURCE_MAX),
		ctx,
		options
	);
	const text = htmlToPlainText(html)
		.replace(URL_RE, "")
		.replace(/#/g, "")
		.replace(/\s+/g, " ")
		.trim();
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
