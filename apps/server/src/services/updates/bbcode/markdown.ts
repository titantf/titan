// Block model to the site's rich text format (Markdown, GitHub flavoured,
// with the legacy [video] tag). Text is escaped so nothing Steam showed as
// plain text turns into Markdown or into one of the site's own tags.
import type { Block, Seg, Style } from "./blocks";

export interface MarkdownOptions {
	/** Our copy of a picture; every image is re-hosted before this runs. */
	mediaUrl: (originalUrl: string) => string;
}

/** Characters that mean something to Markdown or the legacy tags anywhere in a line. */
const INLINE_SPECIAL_RE = /[\\`*_[\]<>!|~&]/g;
/** Characters that start a block when they open a line. */
const LINE_START_RE = /^([#>+=-])/;
/** "1." or "1)" opening a line starts a numbered list. */
const LINE_NUMBER_RE = /^(\d+)([.)])/;
const LEADING_SPACE_RE = /^[ \t]+/;
const EDGE_SPACE_RE = /^(\s*)([\s\S]*?)(\s*)$/;
const SAFE_SCHEME_RE = /^(https?:|mailto:)/i;
const FENCE_RE = /`{3,}/g;

/**
 * The renderer's [video] block rule cuts a paragraph wherever "[video" shows
 * up, even escaped, so that bracket is written as an entity instead.
 */
const VIDEO_BRACKET_RE = /\\\[(?=video)/gi;

/** Escape text so Markdown shows it as written. */
export const escapeMarkdown = (text: string): string =>
	text.replace(INLINE_SPECIAL_RE, "\\$&").replace(VIDEO_BRACKET_RE, "&#91;");

const sameStyle = (a: Style, b: Style) =>
	a.b === b.b && a.i === b.i && a.s === b.s && a.spoiler === b.spoiler;

/** `[label](<href>)` needs `<`, `>` and spaces encoded inside the brackets. */
const linkTarget = (href: string) =>
	href.replace(/[<>\s]/g, (c) => encodeURIComponent(c));

function wrap(inner: string, style: Style): string {
	const match = EDGE_SPACE_RE.exec(inner);
	const [lead, core, trail] = [
		match?.[1] ?? "",
		match?.[2] ?? "",
		match?.[3] ?? "",
	];
	if (!core) {
		return inner;
	}
	let out = core;
	if (style.s) {
		out = `~~${out}~~`;
	}
	if (style.i) {
		out = `*${out}*`;
	}
	if (style.b) {
		out = `**${out}**`;
	}
	if (style.spoiler) {
		out = `[spoiler]${out}[/spoiler]`;
	}
	return `${lead}${out}${trail}`;
}

function segText(seg: Seg, options: MarkdownOptions): string {
	switch (seg.kind) {
		case "text":
			return escapeMarkdown(seg.text);
		case "link": {
			const label =
				inline(seg.label, options).trim() || escapeMarkdown(seg.href);
			if (!SAFE_SCHEME_RE.test(seg.href)) {
				// steam:// and other schemes are not links on the site: show the address.
				const plain = escapeMarkdown(seg.href);
				return label === plain
					? `\`${seg.href.replaceAll("`", "")}\``
					: `${label} (\`${seg.href.replaceAll("`", "")}\`)`;
			}
			return `[${label}](<${linkTarget(seg.href)}>)`;
		}
		case "image":
			return `![${escapeMarkdown(seg.alt)}](<${linkTarget(options.mediaUrl(seg.src))}>)`;
		default:
			return "";
	}
}

/** One line of segments (breaks become new lines). Equal styles share one wrap. */
export function inline(segs: Seg[], options: MarkdownOptions): string {
	let out = "";
	let run = "";
	let runStyle: Style | null = null;
	const end = () => {
		if (runStyle) {
			out += wrap(run, runStyle);
		}
		run = "";
		runStyle = null;
	};
	for (const seg of segs) {
		if (seg.kind === "break") {
			end();
			out += "\n";
			continue;
		}
		if (!(runStyle && sameStyle(runStyle, seg.style))) {
			end();
			runStyle = seg.style;
		}
		run += segText(seg, options);
	}
	end();
	return out
		.split("\n")
		.map((line) =>
			line
				.replace(LEADING_SPACE_RE, "")
				.replace(LINE_START_RE, "\\$1")
				.replace(LINE_NUMBER_RE, "$1\\$2")
				.trimEnd()
		)
		.join("\n");
}

const indent = (text: string, by: string) =>
	text
		.split("\n")
		.map((line, k) => (k === 0 || line === "" ? line : `${by}${line}`))
		.join("\n");

function listMarkdown(
	block: Extract<Block, { kind: "list" }>,
	options: MarkdownOptions
) {
	return block.items
		.map((item, k) => {
			const marker = block.ordered ? `${k + 1}. ` : "- ";
			return `${marker}${indent(writeBlocks(item, options, "\n"), " ".repeat(marker.length))}`;
		})
		.join("\n");
}

function tableMarkdown(
	block: Extract<Block, { kind: "table" }>,
	options: MarkdownOptions
) {
	const width = Math.max(...block.rows.map((r) => r.cells.length));
	const row = (cells: Seg[][]) => {
		const texts = cells.map((c) =>
			inline(c, options).replaceAll("\n", " ").trim()
		);
		while (texts.length < width) {
			texts.push("");
		}
		return `| ${texts.join(" | ")} |`;
	};
	const [head, ...body] = block.rows;
	const lines = [
		row(head?.cells ?? []),
		`|${" --- |".repeat(width)}`,
		...body.map((r) => row(r.cells)),
	];
	return lines.join("\n");
}

function code(text: string) {
	const longest = Math.max(
		2,
		...[...text.matchAll(FENCE_RE)].map((m) => m[0].length)
	);
	const fence = "`".repeat(longest + 1);
	return `${fence}\n${text}\n${fence}`;
}

function blockMarkdown(b: Block, options: MarkdownOptions): string {
	switch (b.kind) {
		case "p":
			return inline(b.segs, options);
		case "h":
			return `${"#".repeat(b.level)} ${inline(b.segs, options).replaceAll("\n", " ")}`;
		case "list":
			return listMarkdown(b, options);
		case "quote": {
			const author = b.author ? `**${escapeMarkdown(b.author)}**\n\n` : "";
			const inner = `${author}${writeBlocks(b.blocks, options)}`;
			return inner
				.split("\n")
				.map((line) => (line ? `> ${line}` : ">"))
				.join("\n");
		}
		case "code":
			return code(b.text);
		case "table":
			return tableMarkdown(b, options);
		case "hr":
			return "---";
		case "video":
			return `[video]${b.url}[/video]`;
		default:
			return "";
	}
}

/**
 * Blocks joined by blank lines. Inside a list item a nested list follows its
 * text on the next line, which keeps the list tight (no paragraph spacing).
 */
export function writeBlocks(
	list: Block[],
	options: MarkdownOptions,
	beforeList = "\n\n"
): string {
	let out = "";
	for (const b of list) {
		const text = blockMarkdown(b, options);
		if (text.trim() === "") {
			continue;
		}
		if (out) {
			out += b.kind === "list" ? beforeList : "\n\n";
		}
		out += text;
	}
	return out;
}
