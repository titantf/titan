// Pure view logic of the lottery screen (bun-tested).
import { formatNumber } from "./format";

/** A player can hold thousands of tickets: the screen draws only the first. */
const SHOWN_NUMBERS = 200;

/** The ticket numbers to draw, and the words for the ones left out. */
export function shownNumbers(numbers: readonly number[]): {
	more: string | null;
	shown: readonly number[];
} {
	const left = numbers.length - SHOWN_NUMBERS;
	return {
		more: left > 0 ? `and ${formatNumber(left)} more` : null,
		shown: numbers.slice(0, SHOWN_NUMBERS),
	};
}
