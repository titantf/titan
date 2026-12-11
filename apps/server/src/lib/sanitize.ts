import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";

/**
 * Server-side Markdown → safe HTML. Raw HTML in the source is escaped, then the
 * rendered output is passed through an allow-list sanitizer (defence in depth).
 * Links get rel="nofollow noopener noreferrer" target="_blank"; only http(s) /
 * mailto URLs and http(s) images survive.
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

const EMOTE_ALT_RE = /^:[A-Za-z0-9_]{1,32}:$/u;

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
	allowedClasses: { code: [/^language-[\w-]+$/u], img: ["emote"] },
	allowedSchemesByTag: { img: ["https"] },
	allowedTags: [...BASE_ALLOWED_TAGS, "input", "span"],
	transformTags: {
		a: (tagName, attribs) => ({
			attribs: {
				...attribs,
				rel: "nofollow noopener noreferrer ugc",
				target: "_blank",
			},
			tagName,
		}),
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
	text.replace(/[&<>"']/gu, (ch) => HTML_ESCAPES[ch] ?? ch);

/** Sanitize already-rendered HTML with the allow-list above. */
export const sanitize = (html: string): string =>
	sanitizeHtml(html, SANITIZE_OPTIONS);

/** Render user Markdown to sanitized HTML (safe for dangerouslySetInnerHTML). */
export function renderMarkdown(markdown: string): string {
	const html = marked.parse(markdown) as string;
	return sanitize(html);
}

/** Strip all tags → plain text (e.g. legacy HTML columns, previews, notifications). */
export const toPlainText = (html: string): string =>
	sanitizeHtml(html, { allowedAttributes: {}, allowedTags: [] })
		.replace(/&nbsp;/gu, " ")
		.replace(/\s+/gu, " ")
		.trim();

/** Normalise user plain text: NFC, strip control chars (keeps \n \t), trim, max length. */
export function cleanText(input: string, maxLength = 10_000): string {
	return (
		input
			.normalize("NFC")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional
			.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "")
			.trim()
			.slice(0, maxLength)
	);
}

/** Plain-text excerpt of sanitized HTML, cut to `maxLength` with an ellipsis. */
export function htmlExcerpt(html: string, maxLength = 200): string {
	const text = toPlainText(html);
	return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** Plain-text excerpt of Markdown (for cards / meta descriptions). */
export const excerpt = (markdown: string, maxLength = 200): string =>
	htmlExcerpt(renderMarkdown(markdown), maxLength);
