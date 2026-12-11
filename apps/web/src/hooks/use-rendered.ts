"use client";

import type { RefObject } from "react";
import { useEffect, useState } from "react";

/**
 * True while the element takes up room on the page. False on the server,
 * until it is measured, and while it or an ancestor is `display: none`
 * (a side panel hidden below a breakpoint or by a Settings look). Use it to
 * hold back live work (polling, a stream) in a part nobody can see.
 */
export function useRendered(ref: RefObject<HTMLElement | null>): boolean {
	const [rendered, setRendered] = useState(false);
	useEffect(() => {
		const el = ref.current;
		if (!el || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(([entry]) => {
			const box = entry?.contentRect;
			setRendered(Boolean(box && (box.width > 0 || box.height > 0)));
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return rendered;
}
