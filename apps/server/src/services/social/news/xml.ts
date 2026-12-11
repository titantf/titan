// A small, non-validating XML reader for RSS and Atom. It is safe by
// construction: it never reads a DTD, never fetches anything and knows only
// the five predefined entities and numeric character references, so external
// entities (XXE) and entity expansion ("billion laughs") cannot happen. A
// document that declares its own entities is refused outright.
export interface XmlElement {
	attrs: Record<string, string>;
	children: XmlElement[];
	/** Local name, lower case ("content:encoded" is "encoded"). */
	name: string;
	/** Namespace prefix as written, lower case ("content"), or "". */
	prefix: string;
	/** The element's markup kept verbatim (Atom `type="xhtml"` content). */
	raw: string;
	/** Text and CDATA directly inside this element, in order. */
	text: string;
}

export class XmlError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "XmlError";
	}
}

/** Bounds on the tree, on top of the byte cap of the fetch. */
export const XML_MAX_DEPTH = 64;
export const XML_MAX_ELEMENTS = 50_000;

const PREDEFINED: Record<string, string> = {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	quot: '"',
};

const ENTITY =
	/&(?<entity>#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z][a-zA-Z0-9]{0,31});/gu;

/**
 * Decodes the predefined entities and character references. Any other named
 * entity stays as written (it would need a DTD), so HTML entities in feed
 * text survive for the HTML-to-text step.
 */
export function decodeXmlEntities(text: string): string {
	if (!text.includes("&")) {
		return text;
	}
	return text.replace(ENTITY, (whole, ref: string) => {
		if (ref.startsWith("#")) {
			const code =
				ref[1] === "x" || ref[1] === "X"
					? Number.parseInt(ref.slice(2), 16)
					: Number.parseInt(ref.slice(1), 10);
			const valid =
				code > 0 && code <= 0x10_ff_ff && !(code >= 0xd8_00 && code <= 0xdf_ff);
			return valid ? String.fromCodePoint(code) : "";
		}
		return PREDEFINED[ref] ?? whole;
	});
}

const NAME = /^[A-Za-z_][\w.:-]*/u;
const ATTR =
	/\s*(?<key>[A-Za-z_][\w.:-]*)\s*=\s*(?<quoted>"(?<double>[^"]*)"|'(?<single>[^']*)')/uy;

function splitName(qname: string): { name: string; prefix: string } {
	const lower = qname.toLowerCase();
	const colon = lower.indexOf(":");
	return colon === -1
		? { name: lower, prefix: "" }
		: { name: lower.slice(colon + 1), prefix: lower.slice(0, colon) };
}

function parseAttrs(source: string): Record<string, string> {
	const attrs: Record<string, string> = {};
	ATTR.lastIndex = 0;
	let match = ATTR.exec(source);
	while (match) {
		const key = (match[1] ?? "").toLowerCase();
		attrs[key] = decodeXmlEntities(match[3] ?? match[4] ?? "");
		match = ATTR.exec(source);
	}
	return attrs;
}

function skipDoctype(xml: string, start: number): number {
	// <!DOCTYPE name PUBLIC "..." "..." [ internal subset ]>
	const bracket = xml.indexOf("[", start);
	const close = xml.indexOf(">", start);
	if (close === -1) {
		throw new XmlError("Unclosed DOCTYPE");
	}
	if (bracket !== -1 && bracket < close) {
		const end = xml.indexOf("]>", bracket);
		const subset = xml.slice(bracket, end === -1 ? undefined : end);
		if (subset.includes("<!ENTITY")) {
			throw new XmlError("Documents that declare entities are refused");
		}
		if (end === -1) {
			throw new XmlError("Unclosed DOCTYPE");
		}
		return end + 2;
	}
	return close + 1;
}

const newElement = (qname: string, attrSource: string): XmlElement => ({
	attrs: parseAttrs(attrSource),
	children: [],
	raw: "",
	text: "",
	...splitName(qname),
});

interface ParseState {
	count: number;
	root: XmlElement | null;
	stack: { el: XmlElement; start: number }[];
}

/** Parses a document and returns its root element. Throws `XmlError`. */
export function parseXml(xml: string): XmlElement {
	const state: ParseState = { count: 0, root: null, stack: [] };
	let i = xml.charCodeAt(0) === 0xfe_ff ? 1 : 0;
	const appendText = (text: string) => {
		const top = state.stack.at(-1);
		if (top) {
			top.el.text += text;
		}
	};
	while (i < xml.length) {
		const lt = xml.indexOf("<", i);
		if (lt === -1) {
			appendText(decodeXmlEntities(xml.slice(i)));
			break;
		}
		if (lt > i) {
			appendText(decodeXmlEntities(xml.slice(i, lt)));
		}
		i = readMarkup(xml, lt, state, appendText);
	}
	if (!state.root) {
		throw new XmlError("No root element");
	}
	if (state.stack.length > 0) {
		throw new XmlError("Unclosed element");
	}
	return state.root;
}

/** The index just past the next `close` from `from`; throws `unclosed` when there is none. */
function skipPast(
	xml: string,
	from: number,
	close: string,
	unclosed: string
): number {
	const end = xml.indexOf(close, from);
	if (end === -1) {
		throw new XmlError(unclosed);
	}
	return end + close.length;
}

/** Reads the markup that starts at `lt` (a `<`); returns the index after it. */
function readMarkup(
	xml: string,
	lt: number,
	state: ParseState,
	appendText: (text: string) => void
): number {
	if (xml.startsWith("<!--", lt)) {
		return skipPast(xml, lt + 4, "-->", "Unclosed comment");
	}
	if (xml.startsWith("<![CDATA[", lt)) {
		const after = skipPast(xml, lt + 9, "]]>", "Unclosed CDATA section");
		appendText(xml.slice(lt + 9, after - 3));
		return after;
	}
	if (xml.startsWith("<?", lt)) {
		return skipPast(xml, lt + 2, "?>", "Unclosed processing instruction");
	}
	if (xml.startsWith("<!DOCTYPE", lt) || xml.startsWith("<!doctype", lt)) {
		return skipDoctype(xml, lt);
	}
	if (xml.startsWith("<!", lt)) {
		throw new XmlError("Unsupported markup declaration");
	}
	if (xml[lt + 1] === "/") {
		return readEndTag(xml, lt, state);
	}
	return readStartTag(xml, lt, state);
}

/** An end tag: closes the open element of the same name. */
function readEndTag(xml: string, lt: number, state: ParseState): number {
	const end = xml.indexOf(">", lt);
	if (end === -1) {
		throw new XmlError("Unclosed end tag");
	}
	const qname = xml.slice(lt + 2, end).trim();
	const open = state.stack.pop();
	if (!open || splitName(qname).name !== open.el.name) {
		throw new XmlError("Mismatched end tag");
	}
	open.el.raw = xml.slice(open.start, end + 1);
	return end + 1;
}

/** A start tag (or a self-closing one): a new element under the open one. */
function readStartTag(xml: string, lt: number, state: ParseState): number {
	const end = findTagEnd(xml, lt);
	const inner = xml.slice(lt + 1, end);
	const selfClosing = inner.endsWith("/");
	const body = selfClosing ? inner.slice(0, -1) : inner;
	const qname = NAME.exec(body)?.[0];
	if (!qname) {
		throw new XmlError("Bad start tag");
	}
	state.count += 1;
	if (state.count > XML_MAX_ELEMENTS || state.stack.length >= XML_MAX_DEPTH) {
		throw new XmlError("The document is too deep or too long");
	}
	const el = newElement(qname, body.slice(qname.length));
	const parent = state.stack.at(-1);
	if (parent) {
		parent.el.children.push(el);
	} else if (state.root) {
		throw new XmlError("More than one root element");
	} else {
		state.root = el;
	}
	if (selfClosing) {
		el.raw = xml.slice(lt, end + 1);
	} else {
		state.stack.push({ el, start: lt });
	}
	return end + 1;
}

/** The `>` that ends a tag, skipping quoted attribute values. */
function findTagEnd(xml: string, lt: number): number {
	let quote = "";
	for (let j = lt + 1; j < xml.length; j += 1) {
		const ch = xml[j];
		if (quote) {
			if (ch === quote) {
				quote = "";
			}
		} else if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (ch === ">") {
			return j;
		}
	}
	throw new XmlError("Unclosed start tag");
}

/* --------------------------------- queries -------------------------------- */

/** Direct children named `name` (local name), optionally with a prefix. */
export const childrenNamed = (
	el: XmlElement,
	name: string,
	prefix?: string
): XmlElement[] =>
	el.children.filter(
		(c) => c.name === name && (prefix === undefined || c.prefix === prefix)
	);

export const child = (
	el: XmlElement,
	name: string,
	prefix?: string
): XmlElement | undefined => childrenNamed(el, name, prefix)[0];

/** All text inside an element and its descendants. */
export function deepText(el: XmlElement): string {
	return el.text + el.children.map(deepText).join("");
}

/** Text of the first direct child `name`, trimmed, or "". */
export const childText = (
	el: XmlElement,
	name: string,
	prefix?: string
): string => {
	const c = child(el, name, prefix);
	return c ? deepText(c).trim() : "";
};
