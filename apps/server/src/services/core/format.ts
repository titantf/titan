/**
 * Site-wide rich-text formatter (legacy preview_format.php + client marked()).
 * Markdown plus the legacy extensions: [center], [spoiler], [color: x],
 * [video]url[/video] and @mentions. Raw HTML is escaped, output is passed
 * through an allow-list sanitizer and is safe for dangerouslySetInnerHTML.
 *
 * Also expands the legacy tokens every surface supported via
 * preview_format.php: `:emote:` shortcodes (batch-resolved from the emote
 * table), `!thread <id>` and `!item <id>` (→ safe internal links). Code spans
 * and fenced blocks are left untouched.
 */
import { EmoteModel, ProfileModel } from "@hype/db";
import type { MarkedExtension, Tokens } from "marked";
import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";
import {
	BASE_ALLOWED_TAGS,
	BASE_SANITIZE_POLICY,
	escapeHtml,
	renderMarkdown,
} from "../../lib/sanitize";
import { SITE_ORIGIN } from "../../lib/site";
import { SPOILER_ATTRIBUTES, spoilerBlock, spoilerTag } from "./spoiler-markup";

const HOST_PREFIX_RE = /^(?:www\.|m\.)/u;
const ID_RE = /^[\w-]{1,64}$/u;
const YT_PATH_RE = /^\/(?:embed|shorts|live)\/(?<id>[\w-]+)/u;
const VIMEO_RE = /^\/(?<id>\d+)/u;
const DAILYMOTION_RE = /(?:\/video\/|^\/)(?<id>[\w]+)/u;
const TWITCH_CLIP_RE = /^\/[\w]+\/clip\/(?<slug>[\w-]+)/u;
const TWITCH_VIDEO_RE = /^\/videos\/(?<id>\d+)/u;
const TWITCH_CHANNEL_RE = /^\/(?<channel>[\w]+)$/u;
const CENTER_START_RE = /\[center\]/iu;
const CENTER_RE = /^\[center\](?<content>[\s\S]+?)\[\/center\]\s*(?:\n|$)/iu;
const VIDEO_START_RE = /\[video/iu;
const VIDEO_RE =
	/^\[video(?:=[\w.-]*)?\](?<url>[\s\S]+?)\[\/video\]\s*(?:\n|$)/iu;
const SPOILER_START_RE = /\[spoiler\]/iu;
const SPOILER_RE = /^\[spoiler\](?<content>[\s\S]+?)\[\/spoiler\]/iu;
const COLOR_START_RE = /\[color/iu;
const COLOR_RE =
	/^\[color:\s*(?<color>red|green|orange|blue|dark|light)\](?<content>[\s\S]+?)\[\/color\]/iu;
const LEGACY_ID_RE = /^\d{1,10}$/u;
const DIGITS_RE = /^\d+$/u;

const COLOR_CLASSES: Record<string, string> = {
	blue: "text-info",
	dark: "text-dark",
	green: "text-success",
	light: "text-light",
	orange: "text-warning",
	red: "text-danger",
};

const safeId = (value: string | null | undefined) =>
	value && ID_RE.test(value) ? value : null;

const youtube = (id: string | null) =>
	id ? `https://www.youtube-nocookie.com/embed/${id}` : null;

/**
 * Twitch only plays embeds whose `parent` is the embedding page's host, so it
 * must be the public site host (a hard-coded localhost broke every Twitch
 * embed in production).
 */
export const TWITCH_PARENT = encodeURIComponent(new URL(SITE_ORIGIN).hostname);

function twitchEmbed(url: URL): string | null {
	const clip = safeId(url.pathname.match(TWITCH_CLIP_RE)?.[1]);
	if (clip) {
		return `https://clips.twitch.tv/embed?clip=${clip}&parent=${TWITCH_PARENT}`;
	}
	const video = url.pathname.match(TWITCH_VIDEO_RE)?.[1];
	if (video) {
		return `https://player.twitch.tv/?video=${video}&parent=${TWITCH_PARENT}&autoplay=false`;
	}
	const channel = safeId(url.pathname.match(TWITCH_CHANNEL_RE)?.[1]);
	return channel
		? `https://player.twitch.tv/?channel=${channel}&parent=${TWITCH_PARENT}&autoplay=false`
		: null;
}

/** Embed builders for the video hosts that still exist (legacy stubs.php had ~170, mostly dead/flash). */
const VIDEO_HOSTS: Record<string, (url: URL) => string | null> = {
	"dai.ly": (url) =>
		((id) => (id ? `https://www.dailymotion.com/embed/video/${id}` : null))(
			safeId(url.pathname.match(DAILYMOTION_RE)?.[1])
		),
	"dailymotion.com": (url) =>
		((id) => (id ? `https://www.dailymotion.com/embed/video/${id}` : null))(
			safeId(url.pathname.match(DAILYMOTION_RE)?.[1])
		),
	"twitch.tv": twitchEmbed,
	"vimeo.com": (url) =>
		((id) => (id ? `https://player.vimeo.com/video/${id}` : null))(
			url.pathname.match(VIMEO_RE)?.[1]
		),
	"youtu.be": (url) => youtube(safeId(url.pathname.slice(1))),
	"youtube-nocookie.com": (url) =>
		youtube(
			safeId(url.searchParams.get("v")) ??
				safeId(url.pathname.match(YT_PATH_RE)?.[1])
		),
	"youtube.com": (url) =>
		youtube(
			safeId(url.searchParams.get("v")) ??
				safeId(url.pathname.match(YT_PATH_RE)?.[1])
		),
};

/** `[video]` URL → https embed URL on an allow-listed host, or null. */
export function videoEmbedUrl(raw: string): string | null {
	const value = raw.trim();
	let url: URL;
	try {
		url = new URL(value.startsWith("www.") ? `https://${value}` : value);
	} catch {
		return null;
	}
	if (!["http:", "https:"].includes(url.protocol)) {
		return null;
	}
	const handler = VIDEO_HOSTS[url.hostname.replace(HOST_PREFIX_RE, "")];
	return handler ? handler(url) : null;
}

const legacyExtensions: MarkedExtension = {
	extensions: [
		spoilerBlock,
		{
			level: "block",
			name: "center",
			renderer(token) {
				return `<div class="text-center">${this.parser.parse((token as Tokens.Generic).tokens ?? [])}</div>`;
			},
			start: (src) => src.match(CENTER_START_RE)?.index,
			tokenizer(src) {
				const match = CENTER_RE.exec(src);
				if (!match) {
					return;
				}
				return {
					raw: match[0],
					tokens: this.lexer.blockTokens(match[1] ?? ""),
					type: "center",
				};
			},
		},
		{
			level: "block",
			name: "video",
			renderer(token) {
				const src = videoEmbedUrl(String((token as Tokens.Generic).url ?? ""));
				return src
					? `<div class="embed"><iframe src="${escapeHtml(src)}" allowfullscreen="true" loading="lazy"></iframe></div>`
					: `<p>${escapeHtml(String((token as Tokens.Generic).url ?? ""))}</p>`;
			},
			start: (src) => src.match(VIDEO_START_RE)?.index,
			tokenizer(src) {
				const match = VIDEO_RE.exec(src);
				return match
					? { raw: match[0], type: "video", url: match[1]?.trim() ?? "" }
					: undefined;
			},
		},
		{
			level: "inline",
			name: "spoiler",
			renderer(token) {
				return `<span class="spoiler">${this.parser.parseInline((token as Tokens.Generic).tokens ?? [])}</span>`;
			},
			start: (src) => src.match(SPOILER_START_RE)?.index,
			tokenizer(src) {
				const match = SPOILER_RE.exec(src);
				return match
					? {
							raw: match[0],
							tokens: this.lexer.inlineTokens(match[1] ?? ""),
							type: "spoiler",
						}
					: undefined;
			},
		},
		{
			level: "inline",
			name: "color",
			renderer(token) {
				const cls =
					COLOR_CLASSES[String((token as Tokens.Generic).color)] ?? "";
				return `<span class="${cls}">${this.parser.parseInline((token as Tokens.Generic).tokens ?? [])}</span>`;
			},
			start: (src) => src.match(COLOR_START_RE)?.index,
			tokenizer(src) {
				const match = COLOR_RE.exec(src);
				return match
					? {
							color: match[1]?.toLowerCase(),
							raw: match[0],
							tokens: this.lexer.inlineTokens(match[2] ?? ""),
							type: "color",
						}
					: undefined;
			},
		},
	],
	renderer: {
		html({ text }) {
			return escapeHtml(text);
		},
	},
};

const marked = new Marked(
	{ async: false, breaks: true, gfm: true },
	legacyExtensions
);

const SANITIZE: sanitizeHtml.IOptions = {
	...BASE_SANITIZE_POLICY,
	allowedAttributes: {
		a: ["href", "title", "rel", "target", "class"],
		code: ["class"],
		div: SPOILER_ATTRIBUTES,
		iframe: ["src", "allowfullscreen", "loading"],
		img: ["src", "alt", "title", "loading", "class"],
		span: SPOILER_ATTRIBUTES,
		td: ["align"],
		th: ["align"],
	},
	allowedClasses: {
		a: ["mention"],
		code: [/^language-[\w-]+$/u],
		div: ["text-center", "embed", "spoiler"],
		img: ["emote"],
		span: ["spoiler", ...Object.values(COLOR_CLASSES)],
	},
	allowedIframeHostnames: [
		"www.youtube-nocookie.com",
		"player.vimeo.com",
		"www.dailymotion.com",
		"player.twitch.tv",
		"clips.twitch.tv",
	],
	allowedSchemesByTag: { iframe: ["https"], img: ["https"] },
	allowedTags: [...BASE_ALLOWED_TAGS, "span", "div", "iframe"],
	transformTags: {
		a: (tagName, attribs) => {
			const internal =
				attribs.href?.startsWith("/") && !attribs.href.startsWith("//");
			return {
				attribs: internal
					? attribs
					: {
							...attribs,
							rel: "nofollow noopener noreferrer ugc",
							target: "_blank",
						},
				tagName,
			};
		},
		img: (tagName, attribs) => ({
			attribs: {
				...attribs,
				loading: "lazy",
				...(EMOTE_ALT_RE.test(attribs.alt ?? "") ? { class: "emote" } : {}),
			},
			tagName,
		}),
		div: spoilerTag,
		span: spoilerTag,
	},
};

const MENTION_RE = /(?<lead>^|[^a-z0-9_/[`])@(?<handle>[a-z0-9_]{1,32})/giu;
const CODE_SPLIT_RE = /(?<code>```[\s\S]*?```|`[^`\n]*`)/gu;
const EMOTE_RE = /:(?<name>[A-Za-z0-9_]{1,32}):/gu;
const HAS_EMOTE_RE = /:[A-Za-z0-9_]{1,32}:/u;
const EMOTE_ALT_RE = /^:[A-Za-z0-9_]{1,32}:$/u;
const THREAD_EMBED_RE = /(?<lead>^|[^\w])!thread (?<id>[A-Za-z0-9]{1,24})/gu;
const ITEM_EMBED_RE = /(?<lead>^|[^\w])!item (?<id>[A-Za-z0-9]{1,24})/gu;
const SAFE_IMAGE_RE = /^(?:[Hh][Tt][Tt][Pp][Ss]:\/\/|\/(?!\/))[^\s()<>]+$/u;
const MAX_EMOTES = 100;

/** Apply `fn` to the parts of `md` outside inline / fenced code. */
function mapOutsideCode(md: string, fn: (text: string) => string): string {
	return md
		.split(CODE_SPLIT_RE)
		.map((part, i) => (i % 2 === 1 ? part : fn(part)))
		.join("");
}

/** Emote image URLs by lower-cased name (one query for the whole text). */
async function resolveEmotes(markdown: string): Promise<Map<string, string>> {
	const names = new Set<string>();
	mapOutsideCode(markdown, (text) => {
		for (const m of text.matchAll(EMOTE_RE)) {
			if (m[1] && names.size < MAX_EMOTES) {
				names.add(m[1]);
			}
		}
		return text;
	});
	if (names.size === 0) {
		return new Map();
	}
	const docs = await EmoteModel.find({ name: { $in: [...names] } })
		.collation({ locale: "en", strength: 2 })
		.select({ image: 1, name: 1 })
		.lean<{ image?: string | null; name: string }[]>();
	return new Map(
		docs
			.filter((d) => d.image && SAFE_IMAGE_RE.test(d.image))
			.map((d) => [d.name.toLowerCase(), d.image as string])
	);
}

/**
 * Expand `:emote:`, `!thread <id>` and `!item <id>` into plain Markdown
 * (images / internal links) before rendering. Unknown emotes stay as text.
 */
export async function expandLegacyTokens(markdown: string): Promise<string> {
	const emotes = await resolveEmotes(markdown);
	return mapOutsideCode(markdown, (text) =>
		text
			.replace(
				THREAD_EMBED_RE,
				(_m, lead: string, id: string) =>
					`${lead}[Thread #${id}](/forum/thread/${id})`
			)
			.replace(
				ITEM_EMBED_RE,
				(_m, lead: string, id: string) =>
					`${lead}[Item #${id}](/inventory?item=${id})`
			)
			.replace(EMOTE_RE, (all, name: string) => {
				const image = emotes.get(name.toLowerCase());
				return image ? `![:${name}:](${encodeURI(image)})` : all;
			})
	);
}

/** Escape text for use inside a Markdown link label. */
const mdLabel = (text: string) => text.replace(/[[\]\\*_`]/gu, "\\$&");

/**
 * Resolve @mentions (legacy numeric profile id, or username) into Markdown
 * links to the profile. Unknown mentions are left as text.
 */
export async function resolveMentions(markdown: string): Promise<string> {
	const handles = new Set<string>();
	for (const m of markdown.matchAll(MENTION_RE)) {
		if (m[2]) {
			handles.add(m[2]);
		}
	}
	if (handles.size === 0) {
		return markdown;
	}
	const list = [...handles].slice(0, 25);
	const numeric = list.filter((h) => LEGACY_ID_RE.test(h)).map(Number);
	const names = list.filter((h) => !DIGITS_RE.test(h));
	const profiles = await ProfileModel.find({
		$or: [
			...(numeric.length ? [{ legacyId: { $in: numeric } }] : []),
			...(names.length ? [{ username: { $in: names } }] : []),
		],
	})
		.collation({ locale: "en", strength: 2 })
		.select({ legacyId: 1, name: 1, steamId: 1, username: 1 })
		.lean();
	const byHandle = new Map<string, { name: string; steamId: string }>();
	for (const p of profiles) {
		const entry = {
			name: p.name || p.username || p.steamId,
			steamId: p.steamId,
		};
		if (typeof p.legacyId === "number") {
			byHandle.set(String(p.legacyId), entry);
		}
		if (p.username) {
			byHandle.set(p.username.toLowerCase(), entry);
		}
	}
	return markdown.replace(MENTION_RE, (all, pre: string, handle: string) => {
		const hit = byHandle.get(handle.toLowerCase());
		return hit ? `${pre}[@${mdLabel(hit.name)}](/u/${hit.steamId})` : all;
	});
}

/** Render with legacy extensions WITHOUT mention lookup (sync). */
export function renderRichTextSync(markdown: string): string {
	return sanitizeHtml(marked.parse(markdown) as string, SANITIZE);
}

/** Full formatter: mentions, emotes, embeds + Markdown + legacy tags → sanitized HTML. */
export async function renderRichText(markdown: string): Promise<string> {
	const source = markdown.replace(/\r/gu, "").slice(0, 20_000);
	return renderRichTextSync(
		await expandLegacyTokens(await resolveMentions(source))
	);
}

/* ---------------------- user content (sync, cached) ----------------------- */

const EMOTE_CACHE_TTL_MS = 5 * 60_000;
let emoteCache = new Map<string, string>();
let emoteCacheAt = 0;
let emoteLoading: Promise<void> | null = null;

/** Load every emote image (small table) into the in-memory cache. */
export function refreshEmoteCache(): Promise<void> {
	emoteLoading ??= EmoteModel.find({}, { image: 1, name: 1 })
		.lean<{ image?: string | null; name: string }[]>()
		.then((docs) => {
			emoteCache = new Map(
				docs
					.filter((d) => d.image && SAFE_IMAGE_RE.test(d.image))
					.map((d) => [d.name.toLowerCase(), d.image as string])
			);
			emoteCacheAt = Date.now();
		})
		.catch(() => undefined)
		.finally(() => {
			emoteLoading = null;
		});
	return emoteLoading;
}

/** Whether `src` is the (encoded) image of a cached emote. */
export function isEmoteImage(src: string): boolean {
	for (const image of emoteCache.values()) {
		if (encodeURI(image) === src || image === src) {
			return true;
		}
	}
	return false;
}

/** Drop the cache (emote created / renamed / deleted). */
export function invalidateEmoteCache(): void {
	emoteCacheAt = 0;
}

function cachedEmotes(markdown: string): Map<string, string> {
	if (
		Date.now() - emoteCacheAt > EMOTE_CACHE_TTL_MS &&
		HAS_EMOTE_RE.test(markdown)
	) {
		// Stale: refresh in the background; this render uses what is cached.
		refreshEmoteCache();
	}
	return emoteCache;
}

/** `expandLegacyTokens` with the cached emote table (no query per render). */
export function expandLegacyTokensSync(markdown: string): string {
	const emotes = cachedEmotes(markdown);
	return mapOutsideCode(markdown, (text) =>
		text
			.replace(
				THREAD_EMBED_RE,
				(_m, lead: string, id: string) =>
					`${lead}[Thread #${id}](/forum/thread/${id})`
			)
			.replace(
				ITEM_EMBED_RE,
				(_m, lead: string, id: string) =>
					`${lead}[Item #${id}](/inventory?item=${id})`
			)
			.replace(EMOTE_RE, (all, name: string) => {
				const image = emotes.get(name.toLowerCase());
				return image ? `![:${name}:](${encodeURI(image)})` : all;
			})
	);
}

/**
 * User/staff content bodies (posts, comments, blog, patches, bios, events,
 * workshop, votes, giveaways, tickets, help): Markdown via `lib/sanitize`
 * plus the legacy `:emote:`, `!thread` and `!item` tokens every legacy
 * surface supported. Sync so DTO mappers can call it per row.
 */
export const renderContentMarkdown = (markdown: string): string =>
	renderMarkdown(expandLegacyTokensSync(markdown));

/** Preview of `renderContentMarkdown` (waits for the emote cache once). */
export async function renderMarkdownWithTokens(
	markdown: string
): Promise<string> {
	if (emoteCacheAt === 0) {
		await refreshEmoteCache();
	}
	return renderContentMarkdown(markdown);
}
