/*
 * What is wrong with a thread's or a reply's text, for the line under its
 * box. Plain function (unit-tested).
 */

/** A thread's text; the API refuses more. */
export const THREAD_MAX_LENGTH = 30_000;

/** Null: it can be sent. `empty` is what to say when there is no text. */
export function textProblem(
	text: string,
	maxLength: number,
	empty: string
): string | null {
	if (!text.trim()) {
		return empty;
	}
	return text.length > maxLength
		? `This is too long. Use at most ${maxLength.toLocaleString("en-US")} characters.`
		: null;
}
