"use client";

import type { ReactNode } from "react";
import { cloneElement, Suspense, useState, useTransition } from "react";
import type { TriggerElement } from "./lazy-dialog";

/**
 * A button whose menu or popover (and the dialogs it opens) is a chunk of its
 * own. Until the first press the page draws `trigger` (with `children` inside
 * it), the same element the loaded popup uses as its trigger; a press
 * (pointer, Enter or Space) swaps in `popup`, the loaded menu with its own
 * trigger, already open. `popup` is a React.lazy component. The swap is a
 * transition, so while the chunk is on the way the stand-in stays the very
 * element the press went to (expanded, and still focused for a keyboard
 * press): nothing jumps, and focus never falls to <body>, where a page's own
 * focus keeper (useRefocusOnChange) could take it. The popup takes focus as
 * it opens and on close returns it to its trigger. Pointing at or focusing the
 * button starts the download early.
 */
export function LazyMenu({
	children,
	haspopup = "menu",
	popup,
	preload,
	trigger,
}: {
	/** The trigger's content; leave out when `trigger` draws its own. */
	children?: ReactNode;
	/** "dialog" for a popover, as Base UI's Popover.Trigger says. */
	haspopup?: "dialog" | "menu";
	/** The popup, rendered open (`defaultOpen`) so it opens as it mounts. */
	popup: ReactNode;
	preload: () => void;
	trigger: TriggerElement;
}) {
	const [active, setActive] = useState(false);
	const [loading, startLoading] = useTransition();
	const standIn = (expanded: boolean, onClick?: () => void) => {
		const props = {
			"aria-expanded": expanded,
			"aria-haspopup": haspopup,
			onClick,
			onFocus: preload,
			onPointerEnter: preload,
		};
		return children === undefined
			? cloneElement(trigger, props)
			: cloneElement(trigger, props, children);
	};
	// One boundary from the first render on: a transition that suspends inside
	// an existing boundary keeps showing the stand-in instead of a fallback.
	return (
		<Suspense fallback={standIn(true)}>
			{active
				? popup
				: standIn(loading, () => startLoading(() => setActive(true)))}
		</Suspense>
	);
}
