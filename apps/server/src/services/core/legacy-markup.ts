/**
 * Text imported from the old titan.tf site → the markup our formatters draw.
 *
 * The old site turned its tags into HTML with plain string replaces, so posts
 * hold forms our parsers do not pair: `[quote]` blocks, `[spoiler=Title]`,
 * `[color=red]`, colours it never had (`[color: purple]`), tags left open or
 * closed twice, and spoilers or colours running over several paragraphs. A
 * `> ` line only quoted that line there, while Markdown pulls the next line
 * into the quote. This rewrites all of that into the dialect both renderers
 * know: Markdown quotes, `[spoiler]…[/spoiler]` and `[color: name]…[/color]`
 * (one of the six old colours), paired and nested properly. It only moves and
 * drops tags and adds Markdown: the result still goes through the renderer's
 * Markdown parse and allow-list sanitizer, so nothing here can add HTML.
 *
 * Broken image and video markup and pasted HTML are repaired first
 * (./legacy-repair.ts). Code spans and fenced blocks are left exactly as
 * written.
 */
import { repairLegacyMarkup, splitAfterVideos } from "./legacy-repair";

/** Which renderer the text is for. */
export type LegacyMarkupTarget =
	/** core/format.ts rich text: spoilers over several lines render as a block. */
	| "rich"
	/** forum/format.ts: tags are bracket replaces after Markdown, one paragraph each. */
	| "forum";

const CODE_RE = /```[\s\S]*?```|`[^`\n]*`/g;
/** Marks a code part while the rest is rewritten (private-use characters). */
const SLOT = "\uE011";
const SLOT_RE = /\uE011(\d+)\uE011/g;
const STRAY_SLOT_RE = /\uE011/g;

const VIDEO_HINT_RE = /\[video[ \t]*=[ \t]*[\w.-]*[ \t]*\]/gi;

const QUOTE_RE =
	/\[quote(?:[ \t]*=[ \t]*(?:"([^"\]\n]{1,40})"|([^\]\n]{1,40})))?[ \t]*\]((?:(?!\[\/?quote\b)[\s\S])*?)\[\/quote\][ \t]*/gi;
const STRAY_QUOTE_RE = /\[\/?quote\b[^\]\n]{0,40}\]/gi;
const MAX_QUOTE_DEPTH = 5;
/** A `> ` line followed straight away by a line that is not quoted. */
const QUOTE_LINE_END_RE = /^([ \t]{0,3}>[^\n]*)\n(?=[ \t]*[^\s>])/gm;

/**
 * An opening or closing spoiler / colour tag in any spelling (groups: 1 the
 * slash, 2 the tag, 3 a quoted value, 4 a bare value), or a blank line (5).
 */
const TAG_RE =
	/\[(\/?)[ \t]*(spoiler|colou?r)\b[ \t]*(?:[:=][ \t]*(?:"([^"\]\n]{0,40})"|([^\]\n]{0,40}?)))?[ \t]*\]|(\n[ \t]*\n)/gi;
const COLORS = new Set(["red", "green", "orange", "blue", "dark", "light"]);
/** A pair of tags with nothing but white space between them. */
const EMPTY_PAIR_RE =
	/\[(?:spoiler|color: [a-z]+)\]([ \t]*)\[\/(?:spoiler|color)\]/g;
/** A spoiler pair (no other spoiler tag inside, as rewriteTags leaves it). */
const SPOILER_PAIR_RE =
	/\[spoiler\]((?:(?!\[\/?spoiler\])[\s\S])*?)\[\/spoiler\]/g;
const BLANK_LINE_RE = /\n[ \t]*\n/;
const MD_SPECIAL_RE = /[\\`*_{}[\]()#+\-.!|<>]/g;
const VALUE_QUOTES_RE = /^["']|["']$/g;

const escapeMd = (text: string) => text.replace(MD_SPECIAL_RE, "\\$&");

type TagKind = "color" | "spoiler";

interface OpenTag {
	kind: TagKind;
	tag: string;
}

const closeTag = (kind: TagKind) =>
	kind === "color" ? "[/color]" : "[/spoiler]";

/** `[quote]` and `[quote=Name]` blocks → Markdown quotes, inner ones first. */
function convertQuotes(text: string): string {
	let out = text;
	for (let depth = 0; depth < MAX_QUOTE_DEPTH; depth += 1) {
		const next = out.replace(
			QUOTE_RE,
			(_m, quoted: string | undefined, bare: string | undefined, body = "") => {
				const name = (quoted ?? bare ?? "").trim();
				const lines = [
					...(name ? [`**${escapeMd(name)}**`] : []),
					...body.trim().split("\n"),
				];
				const quote = lines
					.map((line: string) => (line.trim() ? `> ${line}` : ">"))
					.join("\n");
				return `\n\n${quote}\n\n`;
			}
		);
		if (next === out) {
			break;
		}
		out = next;
	}
	return out.replace(STRAY_QUOTE_RE, "");
}

/** The state of one rewriteTags pass: the text so far and what is open. */
class TagWriter {
	out = "";
	private readonly open: OpenTag[] = [];
	private readonly colors: (string | null)[] = [];
	private spoilerDepth = 0;
	private readonly target: LegacyMarkupTarget;

	constructor(target: LegacyMarkupTarget) {
		this.target = target;
	}

	private readonly splits = (tag: OpenTag) =>
		tag.kind === "color" || this.target === "forum";

	private push(tag: OpenTag) {
		this.out += tag.tag;
		this.open.push(tag);
	}

	private closeAll(tags: OpenTag[]) {
		for (const tag of [...tags].reverse()) {
			this.out += closeTag(tag.kind);
		}
	}

	private close(kind: TagKind) {
		const at = this.open.map((tag) => tag.kind).lastIndexOf(kind);
		if (at < 0) {
			return;
		}
		const above = this.open.splice(at + 1);
		this.closeAll(above);
		this.out += closeTag(kind);
		this.open.splice(at, 1);
		for (const tag of above) {
			this.push(tag);
		}
	}

	private pushColor(name: string | null | undefined) {
		if (name) {
			this.push({ kind: "color", tag: `[color: ${name}]` });
		}
	}

	/** At a blank line, the tags that split per paragraph close and reopen. */
	blankLine(line: string) {
		const from = this.open.findIndex(this.splits);
		const reopen = from < 0 ? [] : this.open.splice(from);
		this.closeAll(reopen);
		this.out += line;
		for (const tag of reopen) {
			this.push(tag);
		}
	}

	spoiler(closing: boolean, value: string) {
		if (closing) {
			if (this.spoilerDepth > 0) {
				this.spoilerDepth -= 1;
				if (this.spoilerDepth === 0) {
					this.close("spoiler");
				}
			}
			return;
		}
		this.spoilerDepth += 1;
		if (this.spoilerDepth !== 1) {
			return;
		}
		if (value) {
			this.out += `**${escapeMd(value)}** `;
		}
		this.push({ kind: "spoiler", tag: "[spoiler]" });
	}

	color(closing: boolean, value: string) {
		if (closing) {
			if (this.colors.length === 0) {
				return;
			}
			if (this.colors.pop()) {
				this.close("color");
			}
			this.pushColor(this.colors.at(-1));
			return;
		}
		if (this.colors.at(-1)) {
			this.close("color");
		}
		const name = value.replace(VALUE_QUOTES_RE, "").toLowerCase();
		this.colors.push(COLORS.has(name) ? name : null);
		this.pushColor(this.colors.at(-1));
	}

	/** Closes what is still open, then drops pairs with nothing inside. */
	finish(): string {
		this.closeAll(this.open);
		let { out } = this;
		let prev = "";
		while (prev !== out) {
			prev = out;
			out = out.replace(EMPTY_PAIR_RE, "$1");
		}
		return out;
	}
}

/**
 * Pair, nest and spell every spoiler and colour tag the way the renderers
 * read them. Unknown colours keep their text without a colour; a colour
 * inside another closes it and reopens it afterwards; a nested spoiler is
 * part of the outer one; a closing tag with nothing open is dropped and a tag
 * left open closes at the end of the text, where the old page closed it.
 * At a blank line, colours (and for the forum, spoilers) close and reopen,
 * so each paragraph gets its own pair.
 */
function rewriteTags(text: string, target: LegacyMarkupTarget): string {
	const writer = new TagWriter(target);
	let last = 0;
	for (const m of text.matchAll(TAG_RE)) {
		writer.out += text.slice(last, m.index);
		last = m.index + m[0].length;
		if (m[5] !== undefined) {
			writer.blankLine(m[0]);
			continue;
		}
		const closing = m[1] === "/";
		const value = (m[3] ?? m[4] ?? "").trim();
		if (m[2]?.toLowerCase() === "spoiler") {
			writer.spoiler(closing, value);
		} else {
			writer.color(closing, value);
		}
	}
	writer.out += text.slice(last);
	return writer.finish();
}

/**
 * A spoiler with a blank line inside starts and ends a line of its own, so
 * the rich-text renderer draws it as one block instead of leaving its tags
 * as text around the paragraphs.
 */
const blockSpoilers = (text: string): string =>
	text.replace(SPOILER_PAIR_RE, (all, body: string, at: number) => {
		if (!BLANK_LINE_RE.test(body)) {
			return all;
		}
		const before = at === 0 || text[at - 1] === "\n" ? "" : "\n";
		const next = text[at + all.length];
		const after = next === undefined || next === "\n" ? "" : "\n";
		return `${before}${all}${after}`;
	});

/** Legacy text in the dialect the target renderer draws (see the top). */
export function normalizeLegacyMarkup(
	text: string,
	target: LegacyMarkupTarget
): string {
	const code: string[] = [];
	let out = text.replace(STRAY_SLOT_RE, "").replace(CODE_RE, (part) => {
		code.push(part);
		return `${SLOT}${code.length - 1}${SLOT}`;
	});
	out = repairLegacyMarkup(out.replace(VIDEO_HINT_RE, "[video]"));
	if (target === "rich") {
		out = splitAfterVideos(out);
	}
	out = convertQuotes(out);
	out = out.replace(QUOTE_LINE_END_RE, "$1\n\n");
	out = rewriteTags(out, target);
	if (target === "rich") {
		out = blockSpoilers(out);
	}
	return out.replace(SLOT_RE, (_m, i: string) => code[Number(i)] ?? "");
}
