"use client";

import { useEffect } from "react";

/** Kept in the history entry: Back returns to where the page was left. */
const SEEN = "replySeen";

/** Starts the page at its comment; what it answers is above it, as on X. */
export function useStartAt(id: string) {
	useEffect(() => {
		const { state } = window.history;
		if (state?.[SEEN] === id) {
			return;
		}
		window.history.replaceState({ ...state, [SEEN]: id }, "");
		document
			.querySelector("[data-main-comment]")
			?.scrollIntoView({ block: "start" });
	}, [id]);
}
