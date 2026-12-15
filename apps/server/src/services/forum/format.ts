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
import { ProfileModel } from "@hype/db";
import { cleanLegacyText } from "@hype/db/lib/legacy-content";
import sanitizeHtml from "sanitize-html";

import {
	BASE_ALLOWED_TAGS,
	BASE_SANITIZE_POLICY,
	renderMarkdown,
} from "../../lib/sanitize";
import { usableEmoteImage } from "../core/emote-image";
import { replaceGoneEmotes } from "../core/legacy-emotes";
import { normalizeLegacyMarkup } from "../core/legacy-markup";
import {
	type LegacyMentions,
	linkLegacyMentions,
	NO_LEGACY_MENTIONS,
	resolveLegacyMentions,
} from "../core/legacy-mentions";
import { type EmoteLite, findEmotesByNames } from "./emotes";

export interface MentionTarget {
	name: string;
	steamId: string;
	userId: string;
}

export interface RenderContext {
	emotes: Map<string, EmoteLite>;
	/** @mentions in legacy text, by mention text (names may hold spaces). */
	legacyMentions?: LegacyMentions;
	mentions: Map<string, MentionTarget>;
}

export interface RenderOptions {
	/** Text imported from the old site (a `legacyId` row). */
	legacy?: boolean;
}

export const EMPTY_RENDER_CONTEXT: RenderContext = {
	emotes: new Map(),
	mentions: new Map(),
};

const CODE_SPLIT = /(```[\s\S]*?```|`[^`\n]*`)/g;
const MENTION_RE = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,32})/g;
const EMOTE_RE = /:([A-Za-z0-9_]{1,32}):/g;
const THREAD_EMBED_RE = /!thread ([A-Za-z0-9]{1,24})/g;
const ITEM_EMBED_RE = /!item ([A-Za-z0-9]{1,24})/g;
const REPLY_TOKEN_RE = /(^|[^a-z0-9_])!reply ([0-9a-f]{1,24})\s?/i;
const NUMERIC_RE = /^\d{1,10}$/;
const STEAMID64_RE = /^\d{17}$/;
const MD_SPECIAL = /[\\`*_{}[\]()#+\-.!|<>]/g;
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

const escapeMd = (text: string) => text.replace(MD_SPECIAL, "\\$&");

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

/** All `@tokens` in the text (outside code), lower-cased, unique. */
export function mentionTokens(md: string): string[] {
	const tokens = new Set<string>();
	mapOutsideCode(md, (text) => {
		for (const m of text.matchAll(MENTION_RE)) {
			if (m[2]) {
				tokens.add(m[2]);
			}
		}
		return text;
	});
	return [...tokens];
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
 * Resolve mention tokens: numeric → legacy user id (Profile.legacyId),
 * 17 digits → SteamID64, otherwise the profile username (case-insensitive).
 */
export async function resolveMentions(
	tokens: string[]
): Promise<Map<string, MentionTarget>> {
	const map = new Map<string, MentionTarget>();
	const list = tokens.slice(0, 50);
	if (list.length === 0) {
		return map;
	}
	const legacyIds = list.filter((t) => NUMERIC_RE.test(t)).map(Number);
	const steamIds = list.filter((t) => STEAMID64_RE.test(t));
	const usernames = list.filter(
		(t) => !(NUMERIC_RE.test(t) || STEAMID64_RE.test(t))
	);
	const or: Record<string, unknown>[] = [];
	if (legacyIds.length > 0) {
		or.push({ legacyId: { $in: legacyIds } });
	}
	if (steamIds.length > 0) {
		or.push({ steamId: { $in: steamIds } });
	}
	if (usernames.length > 0) {
		or.push({ username: { $in: usernames } });
	}
	const profiles = await ProfileModel.find({ $or: or })
		.collation({ locale: "en", strength: 2 })
		.select({ legacyId: 1, name: 1, steamId: 1, userId: 1, username: 1 })
		.limit(100)
		.lean();
	for (const token of list) {
		const lower = token.toLowerCase();
		const profile = profiles.find(
			(p) =>
				String(p.legacyId ?? "") === token ||
				p.steamId === token ||
				(p.username ?? "").toLowerCase() === lower
		);
		if (profile) {
			map.set(token, {
				name: profile.name || profile.username || token,
				steamId: profile.steamId,
				userId: String(profile.userId),
			});
		}
	}
	return map;
}

/**
 * Batch-resolve emotes + mentions used by a set of messages (one query each).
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
	const current = sources.filter((s) => !old.has(s)).join("\n");
	const [emotes, mentions, legacyMentions] = await Promise.all([
		findEmotesByNames(emoteNames(joined)),
		resolveMentions(mentionTokens(current)),
		legacySources.length > 0
			? resolveLegacyMentions(legacySources.map(cleanLegacyText))
			: NO_LEGACY_MENTIONS,
	]);
	return { emotes, legacyMentions, mentions };
}

/** Legacy text in this renderer's dialect, its mentions linked. */
function legacyMarkup(md: string, ctx: RenderContext): string {
	const text = replaceGoneEmotes(
		normalizeLegacyMarkup(cleanLegacyText(md.replace(/\r/g, "")), "forum"),
		(name) => usableEmoteImage(ctx.emotes.get(name)?.image) !== null
	);
	return linkLegacyMentions(
		text,
		ctx.legacyMentions ?? NO_LEGACY_MENTIONS,
		(steamId) => `/profiles/${steamId}`
	);
}

function preprocess(md: string, ctx: RenderContext, legacy: boolean): string {
	return mapOutsideCode(md.replace(/\r/g, ""), (text) =>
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
			.replace(MENTION_RE, (m, lead: string, token: string) => {
				// Legacy mentions were linked by legacyMarkup.
				const target = legacy ? undefined : ctx.mentions.get(token);
				return target
					? `${lead}[@${escapeMd(target.name)}](/profiles/${target.steamId})`
					: m;
			})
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

function postprocess(html: string): string {
	return html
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
		a: ["href", "title", "rel", "target"],
		code: ["class"],
		iframe: ["src", "title", "allow", "allowfullscreen", "loading"],
		img: ["src", "alt", "title", "width", "height", "loading", "class"],
		input: ["type", "checked", "disabled"],
		span: ["class"],
		td: ["align"],
		th: ["align"],
	},
	allowedClasses: {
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
};

/** Render forum markup to sanitized HTML (safe for dangerouslySetInnerHTML). */
export function renderForumMarkdown(
	md: string,
	ctx: RenderContext = EMPTY_RENDER_CONTEXT,
	options: RenderOptions = {}
): string {
	const legacy = options.legacy === true;
	const source = legacy ? legacyMarkup(md, ctx) : md;
	return sanitizeHtml(
		postprocess(renderMarkdown(preprocess(source, ctx, legacy))),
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
