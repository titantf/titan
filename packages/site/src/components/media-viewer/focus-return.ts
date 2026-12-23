import { useLayoutEffect, useRef } from "react";

/**
 * Focus back where it was when a viewer closes. ramka does this itself for a
 * viewer opened by one of its Triggers; opened any other way, it has nothing
 * to give focus back to. Call the result once the viewer has closed: focus
 * goes to `preferred()`, or else to what had it as the viewer opened, and
 * stays put if something has taken it by then.
 */
export function useFocusReturn(
	isOpen: boolean,
	preferred?: () => HTMLElement | null | undefined
): () => void {
	// Read as the viewer opens, before ramka moves focus inside.
	const opener = useRef<HTMLElement | null>(null);
	useLayoutEffect(() => {
		if (isOpen && document.activeElement instanceof HTMLElement) {
			opener.current = document.activeElement;
		}
	}, [isOpen]);

	return () => {
		requestAnimationFrame(() => {
			if (document.activeElement !== document.body) {
				return;
			}
			const back = preferred?.();
			const target = back?.isConnected ? back : opener.current;
			if (target?.isConnected) {
				target.focus({ preventScroll: true });
			}
		});
	};
}
