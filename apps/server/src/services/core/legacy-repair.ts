/**
 * Markup that old titan.tf posts hold broken or in HTML, as Markdown and the
 * old tags the renderers draw. All of these come from live posts:
 *
 * - pasted YouTube embed code (`<iframe src=…>`, often in a `<div>`) and the
 *   few HTML tags players tried (`<br>`, `<hr>`, `<h4>`, `<p>`, `<img>`);
 * - the image button's text with the address typed in the wrong place
 *   (`![image description](https://…( "image title")`), or none at all;
 * - `[video]` left open, misspelt, empty, or with text right after it;
 * - `!item <name>`, headings without a space, bold with spaces inside.
 *
 * It only writes Markdown and tags: the result still goes through the
 * renderer's Markdown parse and allow-list sanitizer, and any other HTML stays
 * text. Callers keep code spans out (core/legacy-markup.ts).
 */

const IFRAME_RE =
	/<iframe\b[^<>]*?\ssrc\s*=\s*["']?(https?:\/\/[^\s"'<>]+)[^<>]*>(?:\s*<\/iframe\s*>)?/gi;
/** Players also typed `scr`. */
const IMG_TAG_RE =
	/<img\b[^<>]*?\ss(?:rc|cr)\s*=\s*["']?(https?:\/\/[^\s"'<>]+)[^<>]*>/gi;
const IMG_ALT_RE = /\salt\s*=\s*"([^"<>[\]\n]*)"/i;
const IMAGE_FILE_RE = /\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i;
const LINE_BREAK_TAG_RE = /<br\s*\/?>/gi;
const RULE_TAG_RE = /<hr\s*\/?>/gi;
const HEADING_OPEN_RE = /<h([1-6])(?:\s[^<>]*)?>[ \t]*/gi;
/** `<h4/>` and `<p/>` were meant as closing tags. */
const BLOCK_TAG_RE =
	/[ \t]*<(?:\/h[1-6]|h[1-6]\s*\/|\/?p|p\s*\/|p\s[^<>]*|\/?div|div\s[^<>]*)>[ \t]*/gi;

/** An address, with the bracket pairs some file names hold. */
const URL = String.raw`https?:\/\/[^\s"()<>]+(?:\([^\s"()<>]*\)[^\s"()<>]*)*`;
/**
 * An image. Group 1 is one that Markdown reads as it is; the rest is broken:
 * 2 the description, 3 the address, 4 what a line break cut off it.
 */
const IMAGE_RE = new RegExp(
	[
		String.raw`(!\[[^\]\n]*\]\(${URL}(?:[ \t]+"[^"\n]*")?[ \t]*\))`,
		String.raw`!\[([^\]\n]*)\][ \t]*\([ \t]*<?(${URL})(?:\n([^\s"()<>]+)(?=[ \t]+"[^"\n]*"\)))?>?[ \t]*\(?(?:[^"\n()]{0,40}"[^"\n)]*"?)?[ \t]*\)?`,
	].join("|"),
	"g"
);
/** The image button's text, no address filled in. */
const EMPTY_IMAGE_RE = /!\[[^\]\n]*\]\([ \t]*(?:"[^"\n)]*")?[ \t]*\)/g;

const VIDEO_TYPO_RE = /\[(\/?)vide0\]/gi;
const VIDEO_URL = String.raw`https?:\/\/[^\s<>[\]]+`;
/** `[video][/video] https://…`: the address after the pair. */
const VIDEO_AFTER_RE = new RegExp(
	String.raw`\[video\][ \t]*\[\/video\][ \t]*(${VIDEO_URL})`,
	"gi"
);
const VIDEO_EMPTY_RE = /\[video\]\s*\[\/video\]/gi;
/** `[video]https://…[video]`: the closing tag without its slash. */
const VIDEO_UNSLASHED_RE = new RegExp(
	String.raw`(\[video\]\s*${VIDEO_URL}\s*)\[video\](?!\s*https?:)`,
	"gi"
);
const VIDEO_OPEN_RE = new RegExp(
	String.raw`\[video\]\s*(${VIDEO_URL})(?!\s*\[\/video\])(?![^\s<>[\]])`,
	"gi"
);
/** A video with more text on its line, which the block parser wants apart. */
const VIDEO_THEN_TEXT_RE = new RegExp(
	String.raw`(\[video\]\s*${VIDEO_URL}\s*\[\/video\])[ \t]*(?=[^\s[]|\[(?!\/))`,
	"gi"
);

/** The old editor wrote an item's name to the end of the line, not an id. */
const ITEM_NAME_RE =
	/(^|[^\w])!item[ \t]+(?!(?:\d{1,10}|[0-9a-f]{24})(?![\w ]))([^\n]{1,80})/gi;
const TIGHT_HEADING_RE = /^([ \t]{0,3}#{2,6})(?=[^\s#])/gm;
const LOOSE_BOLD_RE =
	/(^|[\s(_])\*\*(?:[ \t]+(?=[^*\n]*[^\W\d_])([^*\n]*[^*\s])[ \t]*|([^*\s][^*\n]*?)[ \t]+)\*\*(?=$|[\s.,!?)_])/gm;
/** `**Download:**https://…`: Markdown wants a space after the marks. */
const TIGHT_BOLD_RE = /(^|[\s(])\*\*([^*\s][^*\n]*[^\w\s*])\*\*(?=\w)/gm;
/** Bold marks that end a line; see {@link dropUnopenedBold}. */
const LINE_END_BOLD_RE = /^([^*\n]*[^\s*_])_?\*\*[ \t]*$/gm;
/** A line that is nothing but bold or italic marks. */
const LONE_MARKS_RE = /^[ \t]*(?:\*\*_?|_\*\*)[ \t]*$/gm;

const MD_SPECIAL_RE = /[\\`*_{}[\]()#+\-.!|<>]/g;
const escapeMd = (text: string) => text.replace(MD_SPECIAL_RE, "\\$&");

/** Pasted HTML → Markdown and the old `[video]` tag. */
const convertHtml = (text: string): string =>
	text
		.replace(IFRAME_RE, (_m, url: string) => `\n\n[video]${url}[/video]\n\n`)
		.replace(IMG_TAG_RE, (tag: string, url: string) => {
			const alt = IMG_ALT_RE.exec(tag)?.[1]?.trim() ?? "";
			return IMAGE_FILE_RE.test(url)
				? `![${alt}](<${url}>)`
				: `[${alt || url}](<${url}>)`;
		})
		.replace(LINE_BREAK_TAG_RE, "\n")
		.replace(RULE_TAG_RE, "\n\n---\n\n")
		.replace(
			HEADING_OPEN_RE,
			(_m, level: string) => `\n\n${"#".repeat(Number(level))} `
		)
		.replace(BLOCK_TAG_RE, "\n\n");

const repairImages = (text: string): string =>
	text
		.replace(EMPTY_IMAGE_RE, "")
		.replace(
			IMAGE_RE,
			(
				all,
				fine: string | undefined,
				alt: string | undefined,
				url: string | undefined,
				rest: string | undefined
			) => (fine || !url ? all : `![${alt ?? ""}](${url}${rest ?? ""})`)
		);

const repairVideos = (text: string): string =>
	text
		.replace(VIDEO_TYPO_RE, "[$1video]")
		.replace(VIDEO_AFTER_RE, "[video]$1[/video]")
		.replace(VIDEO_EMPTY_RE, "")
		.replace(VIDEO_UNSLASHED_RE, "$1[/video]")
		.replace(VIDEO_OPEN_RE, "[video]$1[/video]");

/** Bold marks at the end of a line whose paragraph never opened them. */
const dropUnopenedBold = (text: string): string =>
	text.replace(LINE_END_BOLD_RE, (all, line: string, at: number) => {
		const start = text.lastIndexOf("\n\n", at) + 1;
		const marks = text.slice(start, at).split("**").length - 1;
		return marks % 2 ? all : line;
	});

/** Old text with its broken markup repaired (see the top). */
export function repairLegacyMarkup(text: string): string {
	const out = repairVideos(repairImages(convertHtml(text)))
		.replace(
			ITEM_NAME_RE,
			(_m, lead: string, name: string) => `${lead}**${escapeMd(name.trim())}**`
		)
		.replace(TIGHT_HEADING_RE, "$1 ")
		.replace(TIGHT_BOLD_RE, "$1**$2** ")
		.replace(
			LOOSE_BOLD_RE,
			(_m, lead: string, after?: string, before?: string) =>
				`${lead}**${after ?? before ?? ""}**`
		);
	const bare = dropUnopenedBold(out.replace(LONE_MARKS_RE, ""));
	// A post of nothing but "**" keeps it: that is all its author wrote.
	return bare.trim() ? bare : out;
}

/** Each video ends its line: the feed's parser only draws it as a block. */
export const splitAfterVideos = (text: string): string =>
	text.replace(VIDEO_THEN_TEXT_RE, "$1\n\n");
