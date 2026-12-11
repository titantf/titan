// The one-time code field: one real <input> under six drawn boxes, so paste,
// the phone keyboard's code suggestion and a screen reader all see one field.
// Everything here is pure; the component only calls it.

/** Digits of an authenticator app code. */
export const CODE_LENGTH = 6;

const NOT_DIGIT = /\D/gu;

/**
 * What the field holds after the browser hands us `raw` (typing, a paste, an
 * autofill, a backspace): digits only, cut to the code length. A paste of
 * "123 456" or "123-456" becomes "123456"; a paste of text with no digit
 * becomes "".
 */
export function cleanCode(raw: string, length = CODE_LENGTH): string {
	return raw.replace(NOT_DIGIT, "").slice(0, length);
}

/** All boxes are filled: the prompt sends the code by itself. */
export const isCompleteCode = (value: string, length = CODE_LENGTH): boolean =>
	value.length === length && cleanCode(value, length) === value;

export interface CodeBox {
	/** The box the next digit goes into (only while the field has focus). */
	active: boolean;
	/** The digit shown, or "" for an empty box. */
	char: string;
}

/**
 * The six boxes for `value`. The active box is the first empty one; with all
 * six filled it stays on the last, where a backspace takes a digit away.
 */
export function codeBoxes(
	value: string,
	focused: boolean,
	length = CODE_LENGTH
): CodeBox[] {
	const activeIndex = Math.min(value.length, length - 1);
	return Array.from({ length }, (_, i) => ({
		active: focused && i === activeIndex,
		char: value[i] ?? "",
	}));
}
