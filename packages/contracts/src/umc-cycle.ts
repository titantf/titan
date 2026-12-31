/**
 * Reads umc_mapcycle.txt, the Ultimate Mapchooser rotation (Valve KeyValues):
 *
 *   "umc_mapcycle"
 *   {
 *     "Adventure Classics"      <- a group (the playlist players vote in)
 *     {
 *       "maps_invote"  "1"      <- a group option
 *       "cp_dustbowl"  {}       <- a map: a key with a block of its own
 *     }
 *   }
 *
 * Only names come out; options stay in the server's own file. No imports, so
 * staff-map-pools.ts can check the names.
 */

type Token =
	{ kind: "open" } | { kind: "close" } | { kind: "text"; value: string };

interface KvNode {
	children: KvNode[] | null;
	key: string;
}

const SPACE_RE = /\s/;
const BARE_END_RE = /[\s{}"]/;

/** The end of what starts at `at`: a comment, a quoted string or a word. */
function endOf(text: string, at: number, c: string): number {
	if (c === "/" && text.charAt(at + 1) === "/") {
		const end = text.indexOf("\n", at);
		return end < 0 ? text.length : end;
	}
	if (c === '"') {
		const end = text.indexOf('"', at + 1);
		return end < 0 ? text.length : end + 1;
	}
	let end = at;
	while (end < text.length && !BARE_END_RE.test(text.charAt(end))) {
		end += 1;
	}
	return end;
}

/** Braces, quoted strings and bare words; `//` comments dropped. */
function tokenize(text: string): Token[] {
	const out: Token[] = [];
	let at = 0;
	while (at < text.length) {
		const c = text.charAt(at);
		if (c === "{" || c === "}") {
			out.push({ kind: c === "{" ? "open" : "close" });
			at += 1;
			continue;
		}
		if (SPACE_RE.test(c)) {
			at += 1;
			continue;
		}
		const end = endOf(text, at, c);
		if (c === '"') {
			const close = text.charAt(end - 1) === '"' && end - 1 > at;
			out.push({
				kind: "text",
				value: text.slice(at + 1, close ? end - 1 : end),
			});
		} else if (!(c === "/" && text.charAt(at + 1) === "/")) {
			out.push({ kind: "text", value: text.slice(at, end) });
		}
		at = end;
	}
	return out;
}

/** Key/value pairs and key/block pairs; a value has no children. */
function toTree(tokens: Token[]): KvNode[] {
	let at = 0;
	const block = (): KvNode[] => {
		const nodes: KvNode[] = [];
		while (at < tokens.length) {
			const token = tokens[at] as Token;
			at += 1;
			if (token.kind === "close") {
				return nodes;
			}
			if (token.kind === "open") {
				nodes.push({ children: block(), key: "" });
				continue;
			}
			const next = tokens[at];
			if (next?.kind === "open") {
				at += 1;
				nodes.push({ children: block(), key: token.value });
			} else {
				if (next?.kind === "text") {
					at += 1;
				}
				nodes.push({ children: null, key: token.value });
			}
		}
		return nodes;
	};
	return block();
}

/** A plain mapcycle never has braces. */
export const looksLikeUmc = (text: string): boolean => text.includes("{");

const hasMaps = (node: KvNode) =>
	node.children?.some((child) => child.children !== null) ?? false;

/**
 * The groups of a UMC map cycle in file order, each with its maps in order.
 * The outer "umc_mapcycle" block is optional: a paste of the groups alone
 * reads the same.
 */
export function umcGroups(text: string): { group: string; maps: string[] }[] {
	const top = toTree(tokenize(text));
	const only = top.length === 1 ? top[0] : undefined;
	const groups = only?.children?.some(hasMaps) ? only.children : top;
	return groups
		.filter((node) => node.children !== null)
		.map((node) => ({
			group: node.key.trim(),
			maps: (node.children ?? [])
				.filter((child) => child.children !== null)
				.map((child) => child.key.trim())
				.filter(Boolean),
		}));
}
