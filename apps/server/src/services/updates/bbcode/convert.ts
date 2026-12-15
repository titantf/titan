// Steam BBCode to the site's rich text format, in two steps so the importer
// can re-host every picture in between: `readBbcode` parses the post and lists
// its pictures and videos, `writeMarkdown` writes the body with our copies.
import { UPDATE_SUMMARY_MAX } from "@hype/contracts/updates-limits";

import { videoEmbedUrl } from "../../core/format";
import { type Block, flatten, type Seg, toBlocks } from "./blocks";
import { writeBlocks } from "./markdown";
import { parseBbcode } from "./parse";

export interface ReadPost {
	blocks: Block[];
	/** Every picture of the body, in order, each once. */
	images: { emoticon: boolean; src: string }[];
	/** Embed address of every video block, in order. */
	videos: string[];
}

const BLANK_RE = /^\s*$/;
const SPACES_RE = /\s+/g;

const segPlain = (seg: Seg): string => {
	if (seg.kind === "text") {
		return seg.text;
	}
	if (seg.kind === "link") {
		return seg.label.map(segPlain).join("");
	}
	return seg.kind === "break" ? " " : "";
};

/** Plain text of a line of segments. */
export const plain = (segs: Seg[]): string =>
	segs.map(segPlain).join("").replace(SPACES_RE, " ").trim();

/** A line that holds only one link to a video the site can embed. */
function videoLine(line: Seg[]): string | null {
	const visible = line.filter(
		(s) => !(s.kind === "text" && BLANK_RE.test(s.text))
	);
	const [only] = visible;
	if (!(visible.length === 1 && only?.kind === "link")) {
		return null;
	}
	const label = plain(only.label);
	if (label && label !== only.href) {
		return null;
	}
	return videoEmbedUrl(only.href) ? only.href : null;
}

/** A paragraph split around its lines that are a lone video link. */
function splitParagraph(segs: Seg[]): Block[] {
	const out: Block[] = [];
	let line: Seg[] = [];
	let para: Seg[] = [];
	const endPara = () => {
		while (para.at(-1)?.kind === "break") {
			para.pop();
		}
		if (para.length > 0) {
			out.push({ kind: "p", segs: para });
		}
		para = [];
	};
	const endLine = () => {
		const video = videoLine(line);
		if (video) {
			endPara();
			out.push({ kind: "video", url: video });
		} else if (line.length > 0) {
			if (para.length > 0) {
				para.push({ kind: "break" });
			}
			para.push(...line);
		}
		line = [];
	};
	for (const seg of segs) {
		if (seg.kind === "break") {
			endLine();
		} else {
			line.push(seg);
		}
	}
	endLine();
	endPara();
	return out;
}

/** Paragraph lines that are a lone video link become video blocks. */
function liftVideos(list: Block[]): Block[] {
	return list.flatMap((block): Block[] => {
		switch (block.kind) {
			case "list":
				return [{ ...block, items: block.items.map(liftVideos) }];
			case "quote":
				return [{ ...block, blocks: liftVideos(block.blocks) }];
			case "p":
				return splitParagraph(block.segs);
			default:
				return [block];
		}
	});
}

/** Every block, nested ones included, in reading order. */
function eachBlock(list: Block[]): Block[] {
	return list.flatMap((block) => {
		if (block.kind === "list") {
			return [block, ...block.items.flatMap(eachBlock)];
		}
		return block.kind === "quote"
			? [block, ...eachBlock(block.blocks)]
			: [block];
	});
}

/** Pictures (each once) and video embeds of the blocks, in reading order. */
function collect(list: Block[], read: ReadPost) {
	const seen = new Set<string>();
	const visit = (segs: Seg[]) => {
		for (const seg of segs) {
			if (seg.kind === "image" && !seen.has(seg.src)) {
				seen.add(seg.src);
				read.images.push({ emoticon: seg.emoticon, src: seg.src });
			} else if (seg.kind === "link") {
				visit(seg.label);
			}
		}
	};
	visit(flatten(list));
	for (const block of eachBlock(list)) {
		const embed = block.kind === "video" ? videoEmbedUrl(block.url) : null;
		if (embed) {
			read.videos.push(embed);
		}
	}
}

/** Parse a Steam post body. */
export function readBbcode(source: string): ReadPost {
	const read: ReadPost = {
		blocks: liftVideos(toBlocks(parseBbcode(source))),
		images: [],
		videos: [],
	};
	collect(read.blocks, read);
	return read;
}

/** The body in the site's rich text format. */
export function writeMarkdown(
	read: ReadPost,
	mediaUrl: (originalUrl: string) => string
): string {
	return writeBlocks(read.blocks, { mediaUrl });
}

/** Cut at a word with an ellipsis. */
export function clip(text: string, max = UPDATE_SUMMARY_MAX): string {
	if (text.length <= max) {
		return text;
	}
	const cut = text.slice(0, max - 1);
	const space = cut.lastIndexOf(" ");
	return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Blocks a summary reads (headings, code and tables say little on a card). */
const PROSE = new Set<Block["kind"]>(["p", "list", "quote"]);

/** One line of plain text from the start of the post's prose. */
export function summaryOf(read: ReadPost, fallback: string): string {
	const text = plain(flatten(read.blocks.filter((b) => PROSE.has(b.kind))));
	return clip(text || plain(flatten(read.blocks)) || fallback);
}
