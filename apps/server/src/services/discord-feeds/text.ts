// User text for Discord messages.
import { cutText } from "@hype/game-contract";

const DISCORD_MARKDOWN = /[\\*_~|>#[\]()`<]/g;
const URL_SCHEME = /([a-z][a-z0-9+.-]*):(?=\/\/)/gi;
const LINE_BREAKS = /\s*[\r\n]+\s*/g;
const TRAILING_BACKSLASHES = /\\+$/;
const HALF_CHARACTERS = /\p{Surrogate}/gu;

/**
 * Without half an emoji where an earlier cut went through one: Discord refuses
 * a whole message with half a character in it.
 */
export const wholeCharacters = (text: string): string =>
	text.replace(HALF_CHARACTERS, "");

/**
 * User text for a Discord message: one line (no headers, quotes or lists),
 * every Markdown character escaped (no bold, masked links, code, spoilers,
 * custom emoji or timestamps) and links defanged (a zero-width space after
 * `scheme:`), so nothing renders as a clickable link under the site webhook's name.
 */
export function escapeDiscordText(text: string): string {
	return wholeCharacters(text)
		.replace(LINE_BREAKS, " ")
		.trim()
		.replace(URL_SCHEME, "$1:​")
		.replace(DISCORD_MARKDOWN, (ch) => `\\${ch}`);
}

/** Escaped user text cut to `max` characters: no dangling escape, no half emoji. */
export function truncateEscaped(escaped: string, max: number): string {
	if (escaped.length <= max) {
		return escaped;
	}
	const cut = cutText(escaped, max - 1);
	const trailing = cut.length - cut.replace(TRAILING_BACKSLASHES, "").length;
	return `${trailing % 2 === 1 ? cut.slice(0, -1) : cut}…`;
}

/** Escaped and cut in one go. */
export const discordText = (text: string, max: number): string =>
	truncateEscaped(escapeDiscordText(text), max);
