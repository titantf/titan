// Steam BBCode to a tree. Only the tags Steam's announcement editor knows are
// parsed; anything else in square brackets stays literal text, as Steam shows
// it (posts that explain the site's own [center] or [video] syntax keep it).
// Unclosed tags close at the end of their parent, stray closing tags drop.

/** Tags that hold other nodes. */
const CONTAINER_TAGS = new Set([
	"b",
	"i",
	"u",
	"strike",
	"spoiler",
	"h1",
	"h2",
	"h3",
	"url",
	"list",
	"olist",
	"*",
	"quote",
	"table",
	"tr",
	"th",
	"td",
]);
/** Tags whose content is taken verbatim (no tags inside). */
const RAW_TAGS = new Set(["code", "noparse", "img", "previewyoutube"]);
/** Tags without content. */
const VOID_TAGS = new Set(["hr"]);
/**
 * Opening one of these closes the open tags it cannot sit in, back to its
 * container: a new item closes the open item of its list, a new row or cell
 * closes the cell (and row) left unclosed.
 */
const IMPLICIT_CLOSE: Record<string, { closes: string[]; within: string[] }> = {
	"*": { closes: ["*"], within: ["list", "olist"] },
	td: { closes: ["th", "td"], within: ["table", "tr"] },
	th: { closes: ["th", "td"], within: ["table", "tr"] },
	tr: { closes: ["tr", "th", "td"], within: ["table"] },
};

export type BbNode =
	| { type: "text"; value: string }
	| { attr: string | null; children: BbNode[]; name: string; type: "tag" }
	| { attr: string | null; name: string; type: "raw"; value: string }
	| { name: string; type: "emoticon" };

interface OpenTag {
	attr: string | null;
	children: BbNode[];
	name: string;
}

const TAG_RE = /\[(\/?)([a-z0-9]+|\*)(?:=([^\]\n]*))?\]/giy;
/** Steam writes emoticons between two U+02D0 MODIFIER LETTER TRIANGULAR COLON. */
const EMOTICON_RE = /ː([A-Za-z0-9_]{1,40})ː/g;
const QUOTED_RE = /^"(.*)"$/;
const LINE_BREAK_RE = /\r\n?/g;

const isKnown = (name: string) =>
	CONTAINER_TAGS.has(name) || RAW_TAGS.has(name) || VOID_TAGS.has(name);

const cleanAttr = (raw: string | undefined): string | null =>
	raw === undefined ? null : raw.trim().replace(QUOTED_RE, "$1");

/** Text with Steam emoticons split out. */
function textNodes(value: string): BbNode[] {
	const nodes: BbNode[] = [];
	let last = 0;
	for (const match of value.matchAll(EMOTICON_RE)) {
		if (match.index > last) {
			nodes.push({ type: "text", value: value.slice(last, match.index) });
		}
		nodes.push({ name: match[1] ?? "", type: "emoticon" });
		last = match.index + match[0].length;
	}
	if (last < value.length) {
		nodes.push({ type: "text", value: value.slice(last) });
	}
	return nodes;
}

class Parser {
	private readonly root: OpenTag = { attr: null, children: [], name: "" };
	private readonly stack: OpenTag[] = [this.root];
	private text = "";
	private pos = 0;
	private readonly input: string;

	constructor(source: string) {
		this.input = source.replace(LINE_BREAK_RE, "\n");
	}

	run(): BbNode[] {
		while (this.pos < this.input.length) {
			this.step();
		}
		this.flushText();
		while (this.stack.length > 1) {
			this.closeTop();
		}
		return this.root.children;
	}

	private top(): OpenTag {
		return this.stack.at(-1) ?? this.root;
	}

	private flushText() {
		if (this.text.length > 0) {
			this.top().children.push(...textNodes(this.text));
			this.text = "";
		}
	}

	private closeTop() {
		const done = this.stack.pop();
		if (done) {
			this.top().children.push({ ...done, type: "tag" });
		}
	}

	/** Index of the innermost open tag named one of `names` (0 = none). */
	private openIndex(names: string[]): number {
		return Math.max(
			0,
			this.stack.findLastIndex((t, k) => k > 0 && names.includes(t.name))
		);
	}

	private closeDownTo(index: number) {
		while (index > 0 && this.stack.length > index) {
			this.closeTop();
		}
	}

	/** Reads up to the next tag (or the end) and handles it. */
	private step() {
		const open = this.input.indexOf("[", this.pos);
		if (open === -1) {
			this.text += this.input.slice(this.pos);
			this.pos = this.input.length;
			return;
		}
		this.text += this.input.slice(this.pos, open);
		TAG_RE.lastIndex = open;
		const match = TAG_RE.exec(this.input);
		const name = match?.[2]?.toLowerCase() ?? "";
		if (!(match && isKnown(name))) {
			this.text += "[";
			this.pos = open + 1;
			return;
		}
		this.pos = open + match[0].length;
		const attr = cleanAttr(match[3]);
		if (match[1] === "/") {
			this.close(name);
		} else if (RAW_TAGS.has(name)) {
			this.raw(name, attr);
		} else {
			this.open(name, attr);
		}
	}

	private close(name: string) {
		this.flushText();
		if (!VOID_TAGS.has(name)) {
			this.closeDownTo(this.openIndex([name]));
		}
	}

	private raw(name: string, attr: string | null) {
		this.flushText();
		const end = this.input.toLowerCase().indexOf(`[/${name}]`, this.pos);
		const stop = end === -1 ? this.input.length : end;
		this.top().children.push({
			attr,
			name,
			type: "raw",
			value: this.input.slice(this.pos, stop),
		});
		this.pos = end === -1 ? this.input.length : end + name.length + 3;
	}

	private open(name: string, attr: string | null) {
		this.flushText();
		if (VOID_TAGS.has(name)) {
			this.top().children.push({ attr, children: [], name, type: "tag" });
			return;
		}
		const rule = IMPLICIT_CLOSE[name];
		if (rule) {
			const at = this.openIndex(rule.closes);
			if (at > this.openIndex(rule.within)) {
				this.closeDownTo(at);
			}
		}
		this.stack.push({ attr, children: [], name });
	}
}

/** Parse Steam BBCode (any line breaks) into a tree. */
export const parseBbcode = (source: string): BbNode[] =>
	new Parser(source).run();
