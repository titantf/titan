"use client";

import { useEffect, useRef } from "react";

/**
 * Presses the main button of a page for the link that led there (#2030): with
 * `hash` in the address, `press` runs once, as soon as `ready`. The hash then
 * leaves the address, so a reload or a copied link does not press it again.
 */
export function useHashPress(
	hash: `#${string}`,
	ready: boolean,
	press: () => void
) {
	const latest = useRef(press);
	latest.current = press;
	useEffect(() => {
		if (!ready) {
			return;
		}
		const look = () => {
			if (window.location.hash !== hash) {
				return;
			}
			const { pathname, search } = window.location;
			window.history.replaceState(null, "", `${pathname}${search}`);
			latest.current();
		};
		look();
		// The link was followed while the page is open (`followOnPage`).
		window.addEventListener("hashchange", look);
		return () => window.removeEventListener("hashchange", look);
	}, [hash, ready]);
}
