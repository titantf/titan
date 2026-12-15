import { opensNewTab } from "@hype/contracts/own-site";
import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";

/**
 * Server-side Markdown → safe HTML. Raw HTML in the source is escaped, then the
 * rendered output is passed through an allow-list sanitizer (defence in depth).
 * Links to other sites get rel="nofollow noopener noreferrer ugc"
 * target="_blank"; links to our own site stay in the tab (see
 * `linkAttributes`). Only http(s) / mailto URLs and http(s) images survive.
 */
const marked = new Marked({
	async: false,
	breaks: true,
	gfm: true,
	renderer: {
		// Never pass through raw HTML blocks/inline HTML from user input.
		html({ text }) {
			return escapeHtml(text);
		},
	},
});

const EMOTE_ALT_RE = /^:[A-Za-z0-9_]{1,32}:$/;

/** `https:`, `mailto:`, ...: the address names its own scheme. */
const SCHEME_RE = /^[a-z][a-z\d+.-]*:/i;
/** A web address without its scheme, as old posts have them (fix.titan.tf/d/1). */
const BARE_HOST_RE =
	/^(?:[a-z\d-]+\.)+(?:be|com|gg|io|net|org|tf|tv)(?:[/?#]|$)/i;
/** A path, a query or a fragment. */
const ROOTED_RE = /^[/\\?#]/;
const DOT_SEGMENTS_RE = /^(?:\.{0,2}[/\\])+/;

/**
 * The address a written link means. The old site resolved every link from its
 * root, so its patch notes and blog posts say `plus` or `servers`; here that
 * would open /patches/plus. Such a link becomes `/plus`, and a bare host name
 * a web address. Anything with a scheme, a path or a fragment stays.
 */
function linkHref(href: string): string {
	if (href === "" || ROOTED_RE.test(href) || SCHEME_RE.test(href)) {
		return href;
	}
	return BARE_HOST_RE.test(href)
		? `https://${href}`
		: `/${href.replace(DOT_SEGMENTS_RE, "")}`;
}

const OUTSIDE_REL = "nofollow noopener noreferrer ugc";

/**
 * The attributes of a rendered link. Another site opens in a new tab, marked
 * nofollow; our own site (a path, titan.tf or one of its subdomains) loads in
 * the same tab with no rel or target, whatever the source asked for.
 */
export function linkAttributes(
	attribs: sanitizeHtml.Attributes
): sanitizeHtml.Attributes {
	const { rel: _rel, target: _target, ...rest } = attribs;
	// sanitize-html types every attribute as present; an <a> may have no href.
	const written: string | undefined = attribs.href;
	if (written === undefined) {
		return rest;
	}
	const href = linkHref(written.trim());
	rest.href = href;
	return opensNewTab(href)
		? { ...rest, rel: OUTSIDE_REL, target: "_blank" }
		: rest;
}

/**
 * The one Markdown tag allow-list. Dialect sanitizers (forum, core rich text)
 * extend it with their extra tags/classes instead of keeping their own copy.
 */
export const BASE_ALLOWED_TAGS: readonly string[] = [
	"p",
	"br",
	"hr",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"strong",
	"b",
	"em",
	"i",
	"u",
	"s",
	"del",
	"blockquote",
	"code",
	"pre",
	"ul",
	"ol",
	"li",
	"a",
	"img",
	"table",
	"thead",
	"tbody",
	"tr",
	"th",
	"td",
];

/** Scheme/escape policy shared by every sanitizer. */
export const BASE_SANITIZE_POLICY = {
	allowedSchemes: ["http", "https", "mailto"],
	allowProtocolRelative: false,
	disallowedTagsMode: "escape",
} as const satisfies sanitizeHtml.IOptions;

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
	...BASE_SANITIZE_POLICY,
	allowedAttributes: {
		a: ["href", "title", "rel", "target"],
		code: ["class"],
		img: ["src", "alt", "title", "width", "height", "loading", "class"],
		input: ["type", "checked", "disabled"],
		td: ["align"],
		th: ["align"],
	},
	allowedClasses: { code: [/^language-[\w-]+$/], img: ["emote"] },
	allowedSchemesByTag: { img: ["https"] },
	allowedTags: [...BASE_ALLOWED_TAGS, "input", "span"],
	transformTags: {
		a: (tagName, attribs) => ({ attribs: linkAttributes(attribs), tagName }),
		img: (tagName, { class: _class, ...attribs }) => ({
			attribs: {
				...attribs,
				loading: "lazy",
				// `:name:` emotes (expanded by services/core/format) render inline.
				...(EMOTE_ALT_RE.test(attribs.alt ?? "") ? { class: "emote" } : {}),
			},
			tagName,
		}),
		input: (tagName, attribs) =>
			attribs.type === "checkbox"
				? { attribs: { ...attribs, disabled: "" }, tagName }
				: { attribs: {}, tagName: "span" },
	},
};

const HTML_ESCAPES: Record<string, string> = {
	"'": "&#39;",
	'"': "&quot;",
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
};

/** Escape text for inclusion in HTML. */
export const escapeHtml = (text: string): string =>
	text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);

/** Sanitize already-rendered HTML with the allow-list above. */
export const sanitize = (html: string): string =>
	sanitizeHtml(html, SANITIZE_OPTIONS);

/** Render user Markdown to sanitized HTML (safe for dangerouslySetInnerHTML). */
export function renderMarkdown(markdown: string): string {
	const html = marked.parse(markdown) as string;
	return sanitize(html);
}

/** Strip all tags → plain text (e.g. legacy HTML columns, previews, notifications). */
/** A Markdown image, also a broken one whose title never closes. */
const MD_IMAGE_RE = /!\[[^\]\n]*\]\([^\s)]*(?:\s+"[^"\n]*"?)?\)?/g;
/** Old titan.tf media tags: their content is a link, not prose. */
const LEGACY_MEDIA_RE = /\[(img|video)(?:[=:][^\]\n]*)?\][\s\S]*?\[\/\1\]/gi;
/** Old titan.tf spoilers stay hidden in a preview. */
const LEGACY_SPOILER_RE = /\[spoiler\][\s\S]*?\[\/spoiler\]/gi;
/** Old titan.tf block tags: they end a line. */
const LEGACY_BLOCK_TAG_RE =
	/\[\/?(?:center|left|right|justify|quote|code|list|\*|h[1-6]|hr|br)(?:[=:][^\]\n]*)?\]/gi;
/** Old titan.tf inline tags ([b], [color: orange], [url=...], ...): only the text stays. */
const LEGACY_INLINE_TAG_RE =
	/\[\/?(?:b|i|u|s|color|colour|size|font|url|sub|sup|spoiler|img|video)(?:[=:][^\]\n]*)?\]/gi;

/**
 * The source of a plain-text preview: the old site's rich-text tags
 * ([center], [color: orange], [img], ...) and image Markdown removed, so a
 * card never shows raw markup. Brackets that are not those tags, such as a
 * title's "[ENDED]", stay.
 */
export const previewSource = (text: string): string =>
	text
		.replace(LEGACY_MEDIA_RE, " ")
		.replace(LEGACY_SPOILER_RE, "(spoiler)")
		.replace(MD_IMAGE_RE, " ")
		.replace(LEGACY_BLOCK_TAG_RE, "\n")
		.replace(LEGACY_INLINE_TAG_RE, "");

/** Plain text of HTML, Markdown or an old titan.tf post: no tags, no markup. */
export const toPlainText = (html: string): string =>
	sanitizeHtml(previewSource(html), { allowedAttributes: {}, allowedTags: [] })
		.replace(/&nbsp;/g, " ")
		.replace(/\s+/g, " ")
		.trim();

/** Normalise user plain text: NFC, strip control chars (keeps \n \t), trim, max length. */
export function cleanText(input: string, maxLength = 10_000): string {
	return (
		input
			.normalize("NFC")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional
			.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
			.trim()
			.slice(0, maxLength)
	);
}

const NOTE_BLANK_LINES_RE = /\s*\n\s*/g;
const NOTE_SPACES_RE = /[ \t]+/g;

/**
 * A short plain-text note (Secret Santa card and chat, birthday gift note):
 * trimmed, single spaces and line breaks, capped at `max` characters.
 */
export const cleanNote = (input: string, max: number): string =>
	cleanText(input, max * 2)
		.replace(NOTE_SPACES_RE, " ")
		.replace(NOTE_BLANK_LINES_RE, "\n")
		.slice(0, max)
		.trim();

/** Plain-text excerpt of sanitized HTML, cut to `maxLength` with an ellipsis. */
export function htmlExcerpt(html: string, maxLength = 200): string {
	const text = toPlainText(html);
	return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** Plain-text excerpt of Markdown (for cards / meta descriptions). */
export const excerpt = (markdown: string, maxLength = 200): string =>
	htmlExcerpt(renderMarkdown(previewSource(markdown)), maxLength);
