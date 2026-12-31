/**
 * Text of the legacy PHP site. It stored user text slash-escaped ("\\n",
 * "\\'", "\\\""), and browsers posted textarea lines with CR LF. Shared by the
 * importer (packages/migrate) and the legacy post parser (./legacy-post.ts).
 */

/**
 * A slash escape of legacy PHP text (group 1 = the escaped text), or a real
 * CR LF line break (no group).
 */
const LEGACY_TEXT_RE = /\\(r\\n|n|r|'|"|\\)|\r\n/gu;

/**
 * Legacy PHP stored slash-escaped text ("\\n", "\\'", "\\\""); unescape it.
 * Every line break, escaped or real, becomes a single LF. Values that are
 * not strings are returned as they are.
 */
export function unescapeLegacy(value: unknown): unknown {
	if (typeof value !== "string") {
		return value;
	}
	return value.replace(LEGACY_TEXT_RE, (_, c: string | undefined) => {
		switch (c) {
			case undefined:
			case "r\\n":
			case "n":
				return "\n";
			case "r":
				return "";
			default:
				return c;
		}
	});
}

const ESCAPED_QUOTE_RE = /\\(['"])/gu;

/**
 * Only the quotes of old text (`didn\'t`), for rows read as they were stored
 * next to new ones. Every other backslash stays: `C:\new` is a path, not a
 * line break.
 */
export const unescapeLegacyQuotes = (text: string): string =>
	text.replace(ESCAPED_QUOTE_RE, "$1");
