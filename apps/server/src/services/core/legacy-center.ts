import type sanitizeHtml from "sanitize-html";

/**
 * The old editor wrapped headings as `## [center]Title[/center]` and left the
 * odd unpaired `[center]`. Marked only knows `[center]` as a block, so lift it
 * around the heading before parsing and drop unpaired tags after, outside code.
 */
const HEADING_CENTER_RE =
	/^(#{1,6})[ \t]+\[center\]([^\n]*?)\[\/center\][ \t]*$/gim;
const STRAY_CENTER_RE = /\[\/?center\]/gi;
const MD_CODE_SPLIT_RE = /(```[\s\S]*?```|`[^`\n]*`)/;
const HTML_CODE_SPLIT_RE = /(<(?:code|pre)\b[\s\S]*?<\/(?:code|pre)>)/i;

const outsideCode = (text: string, split: RegExp, fn: (t: string) => string) =>
	text
		.split(split)
		.map((part, i) => (i % 2 === 1 ? part : fn(part)))
		.join("");

export const liftHeadingCenter = (markdown: string): string =>
	outsideCode(markdown, MD_CODE_SPLIT_RE, (text) =>
		text.replace(HEADING_CENTER_RE, "[center]\n$1 $2\n[/center]")
	);

export const dropStrayCenter = (html: string): string =>
	outsideCode(html, HTML_CODE_SPLIT_RE, (text) =>
		text.replace(STRAY_CENTER_RE, "")
	);

/**
 * Text that only names the tag ("\[center]", "&#91;center]", as Steam posts
 * and their converter write it) is kept: its bracket rides through parsing as
 * a private-use mark, so the stray-tag clean-up cannot see it.
 */
const NAMED_CENTER_RE = /(?:\\\[|&#91;)(?=\/?center\b)/gi;
const KEEP = "\uE000";
const KEEP_RE = /\uE000/g;

export const keepNamedCenter = (markdown: string): string =>
	outsideCode(markdown, MD_CODE_SPLIT_RE, (text) =>
		text.replace(NAMED_CENTER_RE, KEEP)
	);

/** Parse + sanitize (`render`) with the old editor's centre tags fixed up. */
export const renderCentered = (
	markdown: string,
	render: (md: string) => string
): string =>
	dropStrayCenter(render(liftHeadingCenter(keepNamedCenter(markdown)))).replace(
		KEEP_RE,
		"["
	);

/** Rich-text allow-list plus what plain Markdown allowed: task boxes, image sizes. */
export const contentSanitize = (
	base: sanitizeHtml.IOptions
): sanitizeHtml.IOptions => ({
	...base,
	allowedAttributes: {
		...base.allowedAttributes,
		img: ["src", "alt", "title", "width", "height", "loading", "class"],
		input: ["type", "checked", "disabled"],
	},
	allowedTags: [...(base.allowedTags || []), "input"],
	transformTags: {
		...base.transformTags,
		input: (tagName, attribs) =>
			attribs.type === "checkbox"
				? { attribs: { ...attribs, disabled: "" }, tagName }
				: { attribs: {}, tagName: "span" },
	},
});
