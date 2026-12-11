// Small accessibility helpers shared by client components (no React here, so
// server code and tests can import them).

/** Id of the shell's single <main> (also the skip link's target). */
export const MAIN_CONTENT_ID = "main-content";

/** True when the viewer asked the OS for reduced motion. */
export function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/** `behavior` for scrollIntoView / scrollTo: smooth unless reduced motion. */
export function scrollBehavior(): ScrollBehavior {
	return prefersReducedMotion() ? "auto" : "smooth";
}

/**
 * Move keyboard focus on purpose after the focused control was removed (a
 * dismissed banner, a bought listing): the next frame, so React has
 * committed the new tree. `target` is an element, a selector or a getter;
 * falls back to the page's <main>. Never steals focus from a field the user
 * already moved to.
 */
export function moveFocus(
	target?: HTMLElement | string | (() => HTMLElement | null | undefined) | null
): void {
	if (typeof window === "undefined") {
		return;
	}
	const before = document.activeElement;
	window.requestAnimationFrame(() => {
		const active = document.activeElement;
		const movedOn =
			active !== null &&
			active !== document.body &&
			active !== before &&
			active.isConnected;
		if (movedOn) {
			return;
		}
		let el: HTMLElement | null | undefined = null;
		if (typeof target === "string") {
			el = document.querySelector<HTMLElement>(target);
		} else if (typeof target === "function") {
			el = target();
		} else if (target) {
			el = target;
		}
		if (!el?.isConnected) {
			el = document.querySelector<HTMLElement>(`#${MAIN_CONTENT_ID}`);
		}
		el?.focus({ preventScroll: false });
	});
}

/** Focus the page's <main> (after the focused control unmounted). */
export function focusMainContent(): void {
	moveFocus(null);
}

const ANNOUNCER_ID = "hype-announcer";

/**
 * Polite screen-reader announcement for results that arrive by polling (a
 * coinflip settling, a new trade offer, a posted reply): one shared, visually
 * hidden `role="status"` region, created on first use. Repeating the same
 * text re-announces it.
 */
export function announce(message: string): void {
	if (typeof document === "undefined" || !message) {
		return;
	}
	let region = document.querySelector<HTMLElement>(`#${ANNOUNCER_ID}`);
	if (!region) {
		region = document.createElement("div");
		region.id = ANNOUNCER_ID;
		region.setAttribute("role", "status");
		region.setAttribute("aria-live", "polite");
		region.setAttribute("aria-atomic", "true");
		region.className = "sr-only";
		document.body.append(region);
	}
	const target = region;
	target.textContent = "";
	// A fresh text node after a tick, so identical messages are read again.
	window.setTimeout(() => {
		target.textContent = message;
	}, 50);
}
