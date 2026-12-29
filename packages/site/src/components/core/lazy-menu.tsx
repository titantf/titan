"use client";

import {
	cloneElement,
	type ReactNode,
	Suspense,
	useState,
	useTransition,
} from "react";
import { toast } from "@/lib/toast";
import { AskedPart } from "./asked-part";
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
 * button starts the download early. When the chunk does not load, the button
 * and the page stay as they were, and a toast says so.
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
	const [missed, setMissed] = useState({ refocus: false, times: 0 });
	const [loading, startLoading] = useTransition();
	const standIn = (expanded: boolean, onClick?: () => void) => {
		const props = {
			"aria-expanded": expanded,
			"aria-haspopup": haspopup,
			autoFocus: missed.refocus,
			onClick,
			onFocus: preload,
			onPointerEnter: preload,
		};
		return children === undefined
			? cloneElement(trigger, props)
			: cloneElement(trigger, props, children);
	};
	const onMissing = () => {
		setActive(false);
		// The pressed button is drawn anew: it takes the focus back, unless the
		// player went on to something else.
		const refocus = document.activeElement === document.body;
		setMissed(({ times }) => ({ refocus, times: times + 1 }));
		toast.error("This menu did not load.", {
			description:
				"Reload the page to use it. Send or copy what you typed first.",
			id: "menu-did-not-load",
		});
	};
	// One Suspense boundary from the first render on: a transition that suspends inside
	// an existing boundary keeps showing the stand-in instead of a fallback.
	return (
		<AskedPart key={missed.times} onMissing={onMissing}>
			<Suspense fallback={standIn(true)}>
				{active
					? popup
					: standIn(loading, () => startLoading(() => setActive(true)))}
			</Suspense>
		</AskedPart>
	);
}
