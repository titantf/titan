// Lexical pieces of the legacy LAW grammar (titan/law/function.sp
// `Client_CheckLaw`, `Law_CheckLocal`): comma-separated tokens with
// `;`-separated arguments, the suffixes `!SELF`, `!ENEMY`, `!NOT`, the match
// markers `*` (contains) and `#` (case-sensitive), and the comparison flags
// `e|m|l` (equal, at least, at most). The parser composes these readers.
import type { Compare } from "./filter-schema";

const COMPARE_OPS: Record<string, Compare["op"]> = {
	e: "eq",
	l: "lte",
	m: "gte",
};

/** `<value>;<flag>` as a comparison; null when the flag or the number is invalid. */
export function parseCompare(
	value: string | undefined,
	flag: string | undefined
): Compare | null {
	const op = COMPARE_OPS[(flag ?? "").trim()];
	const n = Number((value ?? "").trim());
	return op && Number.isFinite(n) ? { op, value: n } : null;
}

/** Numeric argument the legacy way: missing or not a number reads as 0. */
export const numberArg = (raw: string | undefined): number =>
	Number(raw ?? 0) || 0;

/** The text without its `!NOT` / `!ENEMY` suffixes, trimmed. */
export const stripSideSuffixes = (raw: string | undefined): string =>
	(raw ?? "").replaceAll("!NOT", "").replaceAll("!ENEMY", "").trim();

export interface MatchMarkers {
	caseSensitive: boolean;
	match: "contains" | "exact";
	/** The text without its markers, trimmed. */
	text: string;
}

/** Read the `#` (case-sensitive) and `*` (contains) markers of a name or map token. */
export function parseMatchMarkers(raw: string): MatchMarkers {
	return {
		caseSensitive: raw.includes("#"),
		match: raw.includes("*") ? "contains" : "exact",
		text: raw.replaceAll("#", "").replaceAll("*", "").trim(),
	};
}
