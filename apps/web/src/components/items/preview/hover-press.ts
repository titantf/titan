// A press on a tile with a preview card (#1806). The card opens a moment after
// the pointer arrives, so a quick click opened the tile's window first and the
// card then came up on top of it. Base UI's Tooltip closes on a press, its
// PreviewCard does not.

/** Marks a button that does nothing but offer its card: a press keeps it. */
export const CARD_ONLY = "data-card-only";

/**
 * Calls `close` when the mouse presses `host` (the button or link a picture
 * sits in): the card goes, and one that waits to open does not open. A finger
 * has its own long press and tap (item-hover.tsx). Returns the clean-up.
 */
export function closeOnMousePress(
	host: HTMLElement,
	close: () => void
): () => void {
	const onPointerDown = (event: PointerEvent) => {
		if (
			event.pointerType !== "touch" &&
			event.button === 0 &&
			!host.hasAttribute(CARD_ONLY)
		) {
			close();
		}
	};
	host.addEventListener("pointerdown", onPointerDown);
	return () => host.removeEventListener("pointerdown", onPointerDown);
}

/**
 * Whether a finger's tap on the picture `el` opens its card: only in a button
 * that does nothing else. A tile with an action of its own keeps the tap.
 */
export const opensOnTap = (el: Element): boolean =>
	el.closest("a[href], button")?.hasAttribute(CARD_ONLY) ?? false;

/**
 * Whether the keyboard focus on `host` came from its window opening, not from
 * the player. A window puts the focus on its first button by itself: when that
 * is a picture, its card would cover the window that just opened.
 */
export const focusedByWindow = (
	host: Element,
	from: EventTarget | null
): boolean => {
	const own = host.closest('[role="dialog"], [role="alertdialog"]');
	return Boolean(own && !own.contains(from as Node | null));
};

/**
 * Whether an open window covers `el`. A modal window puts both marks on the
 * page behind it; a menu puts only the second one there, and a decorative
 * picture has the first one of its own.
 */
export const isUnderWindow = (el: Element | undefined): boolean =>
	Boolean(
		el?.closest('[aria-hidden="true"]') && el.closest("[data-base-ui-inert]")
	);
