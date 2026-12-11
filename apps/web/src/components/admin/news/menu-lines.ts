// How the in-game menu shows a news message: one menu line per line staff
// typed, with no wrapping. A line longer than the menu is wide loses its end,
// so the form previews where that happens. Pure, unit-tested.
import { IN_GAME_NEWS_LINE_WIDTH } from "@hype/contracts/staff-events-news";

const LINE_BREAK = /\r\n?|\n/u;

export interface MenuLine {
	/** What does not fit on the menu line (empty when the line fits). */
	cut: string;
	/** 1-based line number, as staff count them. */
	number: number;
	/** What the menu shows. */
	shown: string;
}

/** Split a message into menu lines of at most `width` characters. */
export function menuLines(
	body: string,
	width = IN_GAME_NEWS_LINE_WIDTH
): MenuLine[] {
	return body.split(LINE_BREAK).map((line, index) => {
		// By code point, so an emoji is not split in half.
		const chars = Array.from(line);
		return {
			cut: chars.slice(width).join(""),
			number: index + 1,
			shown: chars.slice(0, width).join(""),
		};
	});
}

const listOf = (numbers: number[]): string => {
	if (numbers.length <= 1) {
		return String(numbers[0] ?? "");
	}
	return `${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
};

/** Plain words for the lines that are too long, or null when all of them fit. */
export function overflowWarning(
	lines: MenuLine[],
	width = IN_GAME_NEWS_LINE_WIDTH
): string | null {
	const long = lines.filter((l) => l.cut.length > 0).map((l) => l.number);
	if (long.length === 0) {
		return null;
	}
	const which =
		long.length === 1 ? `Line ${long[0]} is` : `Lines ${listOf(long)} are`;
	return `${which} longer than the menu shows (about ${width} characters). The marked end may be cut off in game. Add a line break earlier.`;
}
