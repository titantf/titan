import { useEffect, useState } from "react";

import { keepInMemory } from "./page-memory";

/** Launch options typed in Settings and not saved, while that page is open. */
let unsaved: string | null = null;
keepInMemory<string>(
	"launch-options",
	() => unsaved,
	(typed) => {
		unsaved = typed;
	}
);

/**
 * The text in the launch options box: what is typed, else what is saved. A
 * newly saved value takes the box over, and leaving the page drops the text; a
 * window that was gone in the tray shows it again.
 */
export function useTypedOptions(saved: string | undefined) {
	const [typed, setTyped] = useState(unsaved);
	const [last, setLast] = useState(saved);
	if (saved !== last) {
		setLast(saved);
		if (last !== undefined) {
			setTyped(null);
		}
	}
	useEffect(() => {
		unsaved = typed;
		return () => {
			unsaved = null;
		};
	}, [typed]);
	return [typed ?? saved ?? "", setTyped] as const;
}
