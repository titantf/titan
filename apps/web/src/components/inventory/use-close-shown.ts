"use client";

import { useEffect, useRef } from "react";

/**
 * Closes a window for one item only. An action can end after the player
 * closed its window and opened another item: that one stays open.
 */
export function useCloseShown(shown: string | null, close: () => void) {
	const now = useRef({ close, shown });
	useEffect(() => {
		now.current = { close, shown };
	});
	return (id: string | null) => {
		if (id !== null && now.current.shown === id) {
			now.current.close();
		}
	};
}
