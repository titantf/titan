// Forum markup → safe HTML (legacy preview_format.php + client-side marked()).
//
// Supports the legacy editor hotbar (load_markdown.php) on top of Markdown:
//   [color: red|green|orange|blue|dark|light]..[/color], [center]..[/center],
//   [spoiler]..[/spoiler], [video]<youtube url>[/video], `!thread <id>`,
//   `!item <id>`, `:emote:` and `@<user>` mentions.
// Rendering: custom tokens → Markdown, foundation `renderMarkdown` (escapes raw
// HTML + allow-list sanitizer), custom bracket tags → allow-listed spans /
// youtube-nocookie iframes, then a second allow-list pass (defence in depth).
import { ProfileModel } from "@hype/db";
import sanitizeHtml from "sanitize-html";

import {
	BASE_ALLOWED_TAGS,
	BASE_SANITIZE_POLICY,
	excerpt,
	renderMarkdown,
} from "../../lib/sanitize";
import type { EmoteLite } from "./emotes";
import { findEmotesByNames } from "./emotes";

export interface MentionTarget {
	name: string;
	steamId: string;
	userId: string;
}

export interface RenderContext {
	emotes: Map<string, EmoteLite>;
	mentions: Map<string, MentionTarget>;
}

export const EMPTY_RENDER_CONTEXT: RenderContext = {
	emotes: new Map(),
	mentions: new Map(),
};

const CODE_SPLIT = /(?<code>```[\s\S]*?```|`[^`\n]*`)/gu;
const MENTION_RE = /(?<lead>^|[^A-Za-z0-9_])@(?<handle>[A-Za-z0-9_]{1,32})/gu;
const EMOTE_RE = /:(?<name>[A-Za-z0-9_]{1,32}):/gu;
const THREAD_EMBED_RE = /!thread (?<id>[A-Za-z0-9]{1,24})/gu;
const ITEM_EMBED_RE = /!item (?<id>[A-Za-z0-9]{1,24})/gu;
const REPLY_TOKEN_RE =
	/(?<lead>^|[^a-z0-9_])!reply (?<replyTo>[0-9a-f]{1,24})\s?/iu;
const NUMERIC_RE = /^\d{1,10}$/u;
const STEAMID64_RE = /^\d{17}$/u;
const MD_SPECIAL = /[\\`*_{}[\]()#+\-.!|<>]/gu;
const SAFE_IMAGE_RE = /^(?:https?:\/\/|\/)/iu;
const COLORS = ["red", "green", "orange", "blue", "dark", "light"] as const;
const COLOR_OPEN = new RegExp(
	`\\[color:\\s*(${COLORS.join("|")})\\s*\\]`,
	"giu"
);
const VIDEO_RE =
	/\[video\]\s*(?:<a[^>]*href="(?<href>[^"]+)"[^>]*>[\s\S]*?<\/a>|(?<url>[^\s<[]+))\s*\[\/video\]/giu;
const YOUTUBE_RE =
	/(?:youtube\.com\/(?:watch\?(?:[^"\s]*?&(?:amp;)?)?v=|embed\/|shorts\/)|youtu\.be\/)(?<id>[\w-]{11})/iu;
const CUSTOM_TAG_RE = /\[\/?(?:color(?::\s*[a-z]+)?|center|spoiler|video)\]/giu;
const URL_RE = /https?:\/\/\S+/gu;
/** `[video]url[/video]`: GFM autolinking would swallow the closing tag into the URL. */
const VIDEO_SOURCE_RE =
	/\[video\]\s*(?<url>https?:\/\/[^\s<>[\]]+)\s*\[\/video\]/giu;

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
	const all = content.match(new RegExp(REPLY_TOKEN_RE.source, "giu"));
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

/** Batch-resolve emotes + mentions used by a set of messages (one query each). */
export async function buildRenderContext(
	sources: string[]
): Promise<RenderContext> {
	const joined = sources.join("\n");
	const [emotes, mentions] = await Promise.all([
		findEmotesByNames(emoteNames(joined)),
		resolveMentions(mentionTokens(joined)),
	]);
	return { emotes, mentions };
}

function preprocess(md: string, ctx: RenderContext): string {
	return mapOutsideCode(md.replace(/\r/gu, ""), (text) =>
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
				const target = ctx.mentions.get(token);
				return target
					? `${lead}[@${escapeMd(target.name)}](/profiles/${target.steamId})`
					: m;
			})
			.replace(EMOTE_RE, (m, name: string) => {
				const emote = ctx.emotes.get(name);
				return emote && SAFE_IMAGE_RE.test(emote.image)
					? `![:${name}:](${encodeURI(emote.image)})`
					: m;
			})
	);
}

function videoEmbed(_m: string, href?: string, raw?: string): string {
	const url = (href ?? raw ?? "").replace(/&amp;/gu, "&");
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
		.replace(/\[\/color\]/giu, "</span>")
		.replace(/\[center\]/giu, '<span class="fm-center">')
		.replace(/\[\/center\]/giu, "</span>")
		.replace(/\[spoiler\]/giu, '<span class="fm-spoiler">')
		.replace(/\[\/spoiler\]/giu, "</span>")
		.replace(VIDEO_RE, videoEmbed)
		.replace(
			/<img (?<attrs>[^>]*?)alt="(?<alt>:[A-Za-z0-9_]+:)"/gu,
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
		code: [/^language-[\w-]+$/u],
		img: ["fm-emote"],
		span: [
			/^fm-(?:center|spoiler|color-(?:red|green|orange|blue|dark|light))$/u,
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
	ctx: RenderContext = EMPTY_RENDER_CONTEXT
): string {
	return sanitizeHtml(
		postprocess(renderMarkdown(preprocess(md, ctx))),
		FORUM_SANITIZE
	);
}

/** Plain-text card excerpt (legacy: tags/'#'/newlines/URLs stripped). */
export function forumExcerpt(md: string, max = 300): string {
	const cleaned = md
		.replace(CUSTOM_TAG_RE, "")
		.replace(/!\[[^\]]*\]\([^)]*\)/gu, "")
		.replace(URL_RE, "");
	return excerpt(cleaned, max).replace(/#/gu, "").trim();
}
