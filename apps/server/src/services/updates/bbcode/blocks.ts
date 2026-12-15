// BBCode tree to a small block model (paragraphs, headings, lists, quotes,
// tables, code, rules, video embeds) with styled inline segments. Styles are
// carried down to the text, so a [b] around a list makes the items bold, and
// the Markdown writer never has to nest emphasis across blocks.
import type { BbNode } from "./parse";

export interface Style {
	b: boolean;
	i: boolean;
	s: boolean;
	spoiler: boolean;
}

export type Seg =
	| { kind: "break" }
	| { kind: "text"; style: Style; text: string }
	| { href: string; kind: "link"; label: Seg[]; style: Style }
	| {
			alt: string;
			emoticon: boolean;
			kind: "image";
			src: string;
			style: Style;
	  };

export type Block =
	| { kind: "p"; segs: Seg[] }
	| { kind: "h"; level: number; segs: Seg[] }
	| { items: Block[][]; kind: "list"; ordered: boolean }
	| { author: string | null; blocks: Block[]; kind: "quote" }
	| { kind: "code"; text: string }
	| { kind: "table"; rows: { cells: Seg[][]; header: boolean }[] }
	| { kind: "hr" }
	| { kind: "video"; url: string };

const PLAIN: Style = { b: false, i: false, s: false, spoiler: false };
const URL_RE = /https?:\/\/[^\s[\]<>"]+/g;
const URL_TAIL_RE = /[.,;:!?)'"]+$/;
const BLANK_RE = /^\s*$/;
const HEADING_LEVEL: Record<string, number> = { h1: 2, h2: 3, h3: 4 };
const STYLE_OF: Record<string, keyof Style> = {
	b: "b",
	i: "i",
	spoiler: "spoiler",
	strike: "s",
	u: "b",
};

/** The address of a Steam emoticon picture. */
export const steamEmoticonUrl = (name: string): string =>
	`https://community.fastly.steamstatic.com/economy/emoticon/${encodeURIComponent(name)}`;

/** Text with bare http(s) addresses turned into links. */
function textSegs(text: string, style: Style, autolink: boolean): Seg[] {
	const segs: Seg[] = [];
	const lines = text.split("\n");
	lines.forEach((line, index) => {
		if (index > 0) {
			segs.push({ kind: "break" });
		}
		if (!autolink) {
			if (line) {
				segs.push({ kind: "text", style, text: line });
			}
			return;
		}
		let last = 0;
		for (const match of line.matchAll(URL_RE)) {
			const href = match[0].replace(URL_TAIL_RE, "");
			if (match.index > last) {
				segs.push({ kind: "text", style, text: line.slice(last, match.index) });
			}
			segs.push({
				href,
				kind: "link",
				label: [{ kind: "text", style: PLAIN, text: href }],
				style,
			});
			last = match.index + href.length;
		}
		if (last < line.length) {
			segs.push({ kind: "text", style, text: line.slice(last) });
		}
	});
	return segs;
}

/** Plain text of nodes (a [url] without an address uses its text). */
function plainText(nodes: BbNode[]): string {
	return nodes
		.map((n) => {
			if (n.type === "text" || n.type === "raw") {
				return n.value;
			}
			return n.type === "tag" ? plainText(n.children) : "";
		})
		.join("");
}

/** Blocks flattened into one line of segments (headings, cells, labels). */
export function flatten(blocks: Block[]): Seg[] {
	const out: Seg[] = [];
	for (const part of blocks.flatMap(lineParts)) {
		if (out.length > 0 && part.length > 0) {
			out.push({ kind: "text", style: PLAIN, text: " " });
		}
		for (const seg of part) {
			out.push(
				seg.kind === "break" ? { kind: "text", style: PLAIN, text: " " } : seg
			);
		}
	}
	return out;
}

/** The runs of text a block holds, in reading order. */
function lineParts(block: Block): Seg[][] {
	switch (block.kind) {
		case "p":
		case "h":
			return [block.segs];
		case "list":
			return block.items.map(flatten);
		case "quote":
			return [flatten(block.blocks)];
		case "code":
			return [[{ kind: "text", style: PLAIN, text: block.text }]];
		case "table":
			return block.rows.flatMap((row) => row.cells);
		default:
			return [];
	}
}

/** Collects blocks and the paragraph being written. */
class Builder {
	readonly blocks: Block[] = [];
	private segs: Seg[] = [];

	inline(seg: Seg | Seg[]) {
		this.segs.push(...(Array.isArray(seg) ? seg : [seg]));
	}

	block(block: Block) {
		this.flush();
		this.blocks.push(block);
	}

	/** Ends the paragraph: a blank line (two breaks or more) splits it. */
	flush() {
		let current: Seg[] = [];
		let breaks = 0;
		const end = () => {
			while (current.at(-1)?.kind === "break") {
				current.pop();
			}
			const visible = current.some(
				(s) =>
					s.kind !== "break" && !(s.kind === "text" && BLANK_RE.test(s.text))
			);
			if (visible) {
				this.blocks.push({ kind: "p", segs: current });
			}
			current = [];
		};
		for (const seg of this.segs) {
			if (seg.kind === "break") {
				breaks += 1;
				continue;
			}
			if (breaks >= 2) {
				end();
			} else if (breaks === 1 && current.length > 0) {
				current.push({ kind: "break" });
			}
			breaks = 0;
			current.push(seg);
		}
		end();
		this.segs = [];
	}

	done(): Block[] {
		this.flush();
		return this.blocks;
	}
}

function walkChildren(nodes: BbNode[], style: Style, autolink = true): Block[] {
	const builder = new Builder();
	walk(nodes, style, builder, autolink);
	return builder.done();
}

function listItems(nodes: BbNode[], style: Style): Block[][] {
	const items: Block[][] = [];
	let loose: BbNode[] = [];
	const flushLoose = () => {
		if (loose.some((n) => !(n.type === "text" && BLANK_RE.test(n.value)))) {
			items.push(walkChildren(loose, style));
		}
		loose = [];
	};
	for (const node of nodes) {
		if (node.type === "tag" && node.name === "*") {
			flushLoose();
			const item = walkChildren(node.children, style);
			if (item.length > 0) {
				items.push(item);
			}
		} else {
			loose.push(node);
		}
	}
	flushLoose();
	return items;
}

function tableRows(nodes: BbNode[], style: Style) {
	const rows: { cells: Seg[][]; header: boolean }[] = [];
	let loose: { header: boolean; segs: Seg[] }[] = [];
	const cellOf = (node: BbNode) =>
		node.type === "tag" && (node.name === "th" || node.name === "td")
			? {
					header: node.name === "th",
					segs: flatten(walkChildren(node.children, style)),
				}
			: null;
	const pushRow = (cells: { header: boolean; segs: Seg[] }[]) => {
		if (cells.length > 0) {
			rows.push({
				cells: cells.map((c) => c.segs),
				header: cells.every((c) => c.header),
			});
		}
	};
	for (const node of nodes) {
		if (node.type === "tag" && node.name === "tr") {
			pushRow(loose);
			loose = [];
			pushRow(node.children.map(cellOf).filter((c) => c !== null));
		} else {
			const cell = cellOf(node);
			if (cell) {
				loose.push(cell);
			}
		}
	}
	pushRow(loose);
	return rows;
}

function walkTag(
	node: Extract<BbNode, { type: "tag" }>,
	style: Style,
	builder: Builder,
	autolink: boolean
) {
	const styleKey = STYLE_OF[node.name];
	if (styleKey) {
		walk(node.children, { ...style, [styleKey]: true }, builder, autolink);
		return;
	}
	const level = HEADING_LEVEL[node.name];
	if (level) {
		const segs = flatten(walkChildren(node.children, PLAIN, autolink));
		if (segs.length > 0) {
			builder.block({ kind: "h", level, segs });
		}
		return;
	}
	switch (node.name) {
		case "url": {
			const href = (node.attr ?? plainText(node.children)).trim();
			const label = flatten(walkChildren(node.children, PLAIN, false));
			builder.inline({ href, kind: "link", label, style });
			return;
		}
		case "list":
		case "olist": {
			const items = listItems(node.children, style);
			if (items.length > 0) {
				builder.block({ items, kind: "list", ordered: node.name === "olist" });
			}
			return;
		}
		case "quote": {
			const author = node.attr?.split(";")[0]?.trim() || null;
			builder.block({
				author,
				blocks: walkChildren(node.children, style),
				kind: "quote",
			});
			return;
		}
		case "table": {
			const rows = tableRows(node.children, style);
			if (rows.length > 0) {
				builder.block({ kind: "table", rows });
			}
			return;
		}
		case "hr":
			builder.block({ kind: "hr" });
			return;
		default:
			// "*", "tr", "th", "td" outside their parent: keep the content.
			walk(node.children, style, builder, autolink);
	}
}

function walk(
	nodes: BbNode[],
	style: Style,
	builder: Builder,
	autolink: boolean
) {
	for (const node of nodes) {
		if (node.type === "text") {
			builder.inline(textSegs(node.value, style, autolink));
		} else if (node.type === "emoticon") {
			builder.inline({
				alt: `:${node.name}:`,
				emoticon: true,
				kind: "image",
				src: steamEmoticonUrl(node.name),
				style,
			});
		} else if (node.type === "raw") {
			walkRaw(node, style, builder);
		} else {
			walkTag(node, style, builder, autolink);
		}
	}
}

function walkRaw(
	node: Extract<BbNode, { type: "raw" }>,
	style: Style,
	builder: Builder
) {
	if (node.name === "code") {
		const text = node.value.replace(/^\n+|\n+$/g, "");
		if (text) {
			builder.block({ kind: "code", text });
		}
	} else if (node.name === "img") {
		const src = node.value.trim();
		if (src) {
			builder.inline({ alt: "", emoticon: false, kind: "image", src, style });
		}
	} else if (node.name === "previewyoutube") {
		const id = (node.attr ?? "").split(";")[0]?.trim();
		if (id) {
			builder.block({
				kind: "video",
				url: `https://www.youtube.com/watch?v=${id}`,
			});
		}
	} else {
		builder.inline(textSegs(node.value, style, false));
	}
}

/** The block model of a parsed post. */
export const toBlocks = (nodes: BbNode[]): Block[] =>
	walkChildren(nodes, PLAIN);
