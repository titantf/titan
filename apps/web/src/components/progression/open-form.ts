// A form over data that may load again while it is open (#4266): what somebody
// typed stays, together with the copy of the data it was typed over.
import { useState } from "react";

export interface OpenForm<T, V> {
	/** The loaded data the value belongs to. */
	base: T;
	value: V;
}

/**
 * The form to show. Untouched it follows what was loaded last; once somebody
 * typed (`typed`), newer data leaves it as it is.
 */
export const shownForm = <T, V>(
	typed: OpenForm<T, V> | null,
	loaded: T,
	start: (loaded: T) => V
): OpenForm<T, V> => typed ?? { base: loaded, value: start(loaded) };

export function useOpenForm<T, V>(loaded: T, start: (loaded: T) => V) {
	const [typed, setTyped] = useState<OpenForm<T, V> | null>(null);
	return {
		...shownForm(typed, loaded, start),
		/** Something was typed. */
		change: (next: (value: V) => V) =>
			setTyped((old) => {
				const { base, value } = shownForm(old, loaded, start);
				return { base, value: next(value) };
			}),
		/** Drop what was typed and show the loaded data. */
		reset: () => setTyped(null),
	};
}
