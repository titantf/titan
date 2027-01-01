import { type RefObject, useRef } from "react";

import { showAlert } from "@/lib/dialog";
import { insertAt } from "@/lib/reactions";

/** What a text box can do; in a browser it is the page's own box. */
interface TextBox {
	focus: () => void;
	setSelection?: (start: number, end: number) => void;
	setSelectionRange?: (start: number, end: number) => void;
}

/** The picker over the box has gone by then, and the new text is drawn. */
const FOCUS_MS = 150;

/** Puts an emoji in a text where its cursor was before the picker opened. */
export function useInsertAtCursor({
	box,
	max,
	onChange,
	text,
}: {
	box: RefObject<TextBox | null>;
	max: number;
	onChange: (text: string) => void;
	text: string;
}) {
	const selection = useRef<{ end: number; start: number } | null>(null);
	return {
		insert: (piece: string) => {
			const next = insertAt(text, selection.current, piece, max);
			if (!next) {
				showAlert("No room for it", "The text is as long as it can be.");
				return;
			}
			const { cursor } = next;
			selection.current = { end: cursor, start: cursor };
			onChange(next.text);
			setTimeout(() => {
				const at = box.current;
				at?.focus();
				(at?.setSelection ?? at?.setSelectionRange)?.call(at, cursor, cursor);
			}, FOCUS_MS);
		},
		onSelectionChange: (event: {
			nativeEvent: { selection: { end: number; start: number } };
		}) => {
			selection.current = event.nativeEvent.selection;
		},
	};
}
