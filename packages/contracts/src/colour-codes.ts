// Inline colour codes in legacy item names, the one parser of the site, the
// server and the rule the game plugin ports. No imports: client components
// read it.
//
// The legacy format, read from the legacy sources:
// - Website: every item name is shown with `preg_replace('/#[0-9a-fA-F]{6}/',
//   '', $name)` (inventory, market, shop, cart, battlepass, admin), and the
//   workshop name tag preview colours what follows each code
//   (`/(#[0-9a-f]{6})(\s*[\w,]+\s*)/gi`, workshop_item.php `parseColors`).
// - Game: chat/stock.sp `FormatName` turns every "#" of a tag into "\x07",
//   TF2's "next 6 hex digits are the colour" byte, so each `#rrggbb` colours
//   everything after it until the next code.
// So a code is "#" plus exactly 6 hex digits, and it colours what follows:
// "#3379852#3b9aab0#43bbd42#4bdeff1" is "2021" in four blues. Codes are the
// only colour form in item and tag names. `{white}` style names and
// "\x07"/"\x08" bytes exist only in plugin chat strings, which the server
// already cleans of control bytes; the raw bytes are dropped here too.
// A "#" that is not followed by 6 hex digits ("#1 Fan", "C#", "#abc") is
// plain text and stays.

/** A run of text in one colour (hex without "#", lower case; "" = default). */
export interface ColourRun {
	color: string;
	text: string;
}

const CODE = /#(?<hex>[0-9a-f]{6})/giu;
/** TF2 chat colour bytes: \x07 + 6 hex, \x08 + 8 hex (with alpha). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: TF2 chat colour bytes
const CHAT_BYTES = /\u0007[0-9a-f]{6}|\u0008[0-9a-f]{8}/giu;
// biome-ignore lint/suspicious/noControlCharactersInRegex: TF2 chat colour bytes
const HAS_CODE = /#[0-9a-f]{6}|\u0007[0-9a-f]{6}|\u0008[0-9a-f]{8}/iu;
const FIRST_CODE = /#(?<hex>[0-9a-f]{6})/iu;
const LEADING_HASH = /^#/u;

/** True when `text` carries at least one colour code. */
export const hasColourCodes = (text: string | null | undefined): boolean =>
	HAS_CODE.test(text ?? "");

/** `text` without its colour codes, nothing else touched. */
export const stripColourCodes = (text: string | null | undefined): string =>
	(text ?? "").replace(CODE, "");

/**
 * The text a reader sees: every code removed, the legacy `''` un-doubled.
 * For aria-labels, alt text, page titles, search, notifications and any
 * other place that takes a plain string.
 */
export const plainText = (text: string | null | undefined): string =>
	(text ?? "").replace(CHAT_BYTES, "").replace(CODE, "").replaceAll("''", "'");

/**
 * `text` cut at its codes, nothing else touched: it starts in `base` (hex
 * without "#", "" for the default colour) and every code colours what
 * follows. Empty runs are dropped and neighbours in one colour are merged.
 */
export function splitColourCodes(
	text: string | null | undefined,
	base = ""
): ColourRun[] {
	const source = text ?? "";
	const runs: ColourRun[] = [];
	const push = (runColor: string, part: string) => {
		if (!part) {
			return;
		}
		const prev = runs.at(-1);
		if (prev && prev.color === runColor) {
			prev.text += part;
		} else {
			runs.push({ color: runColor, text: part });
		}
	};
	let color = base.replace(LEADING_HASH, "").toLowerCase();
	let last = 0;
	for (const match of source.matchAll(CODE)) {
		const at = match.index ?? 0;
		push(color, source.slice(last, at));
		color = (match[1] ?? "").toLowerCase();
		last = at + match[0].length;
	}
	push(color, source.slice(last));
	return runs;
}

/**
 * The coloured runs of `text` as a reader sees them (`splitColourCodes`
 * after the chat bytes are dropped and the legacy `''` is un-doubled), so
 * text without codes is one run in `base`. Spaces are kept as written.
 */
export const colourRuns = (
	text: string | null | undefined,
	base = ""
): ColourRun[] =>
	splitColourCodes(
		(text ?? "").replace(CHAT_BYTES, "").replaceAll("''", "'"),
		base
	);

/** The first code's colour (hex without "#", lower case), "" when none. */
export const firstColour = (text: string | null | undefined): string =>
	(FIRST_CODE.exec(text ?? "")?.[1] ?? "").toLowerCase();
