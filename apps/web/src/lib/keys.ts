/**
 * Enter (and the tag comma) for text fields that send or commit on a key.
 * While an input method editor (IME: Chinese, Japanese, Korean and more) is
 * composing, Enter picks the candidate text and must not send it too.
 * Browsers flag that keydown with `isComposing`. Safari sends the keydown
 * that confirms a candidate after `compositionend`, so `isComposing` is
 * false there, but its keyCode is 229 like every key the IME takes.
 */

/** The parts of a keydown the checks read: a DOM KeyboardEvent or React's. */
export interface KeyDownLike {
	readonly isComposing?: boolean;
	readonly key: string;
	readonly keyCode: number;
	readonly nativeEvent?: { readonly isComposing: boolean };
}

/** The keyCode of a keydown the IME handles (Safari's confirming Enter). */
const IME_KEY_CODE = 229;

/** True while the key belongs to an IME composition, not to the field. */
export function isComposing(event: KeyDownLike): boolean {
	const composing = event.nativeEvent?.isComposing ?? event.isComposing;
	return composing === true || event.keyCode === IME_KEY_CODE;
}

/** Enter that should send or commit: not one that confirms IME text. */
export function isSubmitEnter(event: KeyDownLike): boolean {
	return event.key === "Enter" && !isComposing(event);
}

/** Enter or a comma that ends a tag, outside an IME composition. */
export function isTagEnd(event: KeyDownLike): boolean {
	return (event.key === "Enter" || event.key === ",") && !isComposing(event);
}
