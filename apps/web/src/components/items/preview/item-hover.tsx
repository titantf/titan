"use client";

// The item preview on hover: one shared card for every item picture on the
// page (a hover card handle; each picture passes its item as the payload).
// Opens on mouse hover, on keyboard focus (of the picture, or of the button
// or link the picture sits in; not when a window that opens puts the focus
// there), on a long press on touch screens, and there on a
// tap too where the tile does nothing else. Escape,
// moving away, a tap outside or losing focus close it, and so does a click on
// the button or link the picture sits in. The focused element points at the
// card with aria-describedby while it is open.
import { plainText } from "@hype/contracts/colour-codes";
import { HoverCardPrimitive } from "@hype/ui/components/hover-card";
import {
	type ComponentPropsWithRef,
	createContext,
	type ReactElement,
	type MouseEvent as ReactMouseEvent,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";

import { tabIntoCard } from "./card-tab";
import { itemPreviewHandle as handle, ITEM_PREVIEW_ID } from "./handle";
import { closeOnMousePress, focusedByWindow, opensOnTap } from "./hover-press";
import type { ShownItem } from "./preview-data";
import { holdCard } from "./touch-hold";

/**
 * True inside an ItemHover: a picture there (an ItemImg in a tile that opens
 * the card itself) adds no second trigger.
 */
export const InItemHover = createContext(false);

const OPEN_DELAY_MS = 250;
const CLOSE_DELAY_MS = 120;
const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP_PX = 10;

/** Focusable things a picture can sit in (the tile's button or link). */
const FOCUS_HOST =
	"a[href], button, [role='button'], [role='link'], [tabindex]:not([tabindex='-1']), summary";

const findCard = () => document.getElementById(ITEM_PREVIEW_ID);

function addDescribedBy(el: Element) {
	const ids = (el.getAttribute("aria-describedby") ?? "").split(" ");
	if (!ids.includes(ITEM_PREVIEW_ID)) {
		el.setAttribute(
			"aria-describedby",
			[...ids.filter(Boolean), ITEM_PREVIEW_ID].join(" ")
		);
	}
}

function removeDescribedBy(el: Element) {
	const ids = (el.getAttribute("aria-describedby") ?? "")
		.split(" ")
		.filter((id) => id && id !== ITEM_PREVIEW_ID);
	if (ids.length > 0) {
		el.setAttribute("aria-describedby", ids.join(" "));
	} else {
		el.removeAttribute("aria-describedby");
	}
}

/**
 * Makes `render` (an item picture) open the item preview. The picture keeps
 * its own element and classes; the trigger adds handlers to it.
 */
export function ItemHover({
	item,
	render,
	label,
}: {
	item: ShownItem;
	render: ReactElement;
	/** Accessible name when the picture itself becomes the focus stop. */
	label?: string;
}) {
	const id = useId();
	// Typed as the trigger's default anchor; `render` swaps in the picture.
	const ref = useRef<HTMLAnchorElement | null>(null);
	const press = useRef<{
		timer: number;
		x: number;
		y: number;
		opened: boolean;
	} | null>(null);
	/** The last press was a finger's: a click by itself does not say so. */
	const finger = useRef(false);
	/** No button or link around the picture: the picture takes focus itself. */
	const [ownFocus, setOwnFocus] = useState(false);

	useEffect(() => {
		const el = ref.current;
		if (!el) {
			return;
		}
		// The picture is the button itself (the card's own focus handling
		// opens it), sits in one (focus of that opens it), or takes focus.
		const self = el.matches(FOCUS_HOST);
		// The card opens by itself on the focus of such a picture, also when its
		// window put the focus there: closed again before it shows.
		const keepShut = (event: FocusEvent) => {
			if (
				el.matches(":focus-visible") &&
				focusedByWindow(el, event.relatedTarget)
			) {
				queueMicrotask(() => handle.close());
			}
		};
		const host = self ? el : el.parentElement?.closest<HTMLElement>(FOCUS_HOST);
		if (!host) {
			// Hidden from assistive tech (decorative copies, toasts): no Tab stop.
			setOwnFocus(!el.closest('[aria-hidden="true"]'));
			const stopOwnTab = tabIntoCard(el, findCard);
			el.addEventListener("focus", keepShut);
			return () => {
				stopOwnTab();
				el.removeEventListener("focus", keepShut);
			};
		}
		setOwnFocus(false);
		// Only a card that keyboard focus opened closes when focus leaves. A
		// tap on a tile focuses its link too, and a later tap on the card's
		// own play button must not close the card it sits in.
		let openedByFocus = false;
		const onFocus = (event: FocusEvent) => {
			if (self) {
				keepShut(event);
			}
			if (
				host.matches(":focus-visible") &&
				!focusedByWindow(host, event.relatedTarget)
			) {
				addDescribedBy(host);
				if (!self) {
					openedByFocus = true;
					handle.open(id);
				}
			}
		};
		const onBlur = (event: FocusEvent) => {
			removeDescribedBy(host);
			const next = event.relatedTarget;
			const intoCard =
				next instanceof Node &&
				document.getElementById(ITEM_PREVIEW_ID)?.contains(next);
			if (openedByFocus && !intoCard && handle.isOpen) {
				handle.close();
			}
			openedByFocus = false;
		};
		host.addEventListener("focus", onFocus);
		host.addEventListener("blur", onBlur);
		// Closing also drops an open that is still waiting for its delay.
		const stopPress = closeOnMousePress(host, () => handle.close());
		const stopTab = tabIntoCard(host, findCard);
		return () => {
			stopPress();
			stopTab();
			host.removeEventListener("focus", onFocus);
			host.removeEventListener("blur", onBlur);
			removeDescribedBy(host);
		};
	}, [id]);

	useEffect(() => {
		const el = ref.current;
		return () => {
			if (press.current) {
				window.clearTimeout(press.current.timer);
			}
			// The card goes with the picture that opened it (#1189): one in a
			// panel, drawer or dialog that closes would otherwise stay on screen
			// (on phones a bottom drawer) with nothing left to anchor it.
			if (el?.hasAttribute("data-popup-open") && handle.isOpen) {
				handle.close();
			}
		};
	}, []);

	const cancelPress = () => {
		if (press.current && !press.current.opened) {
			window.clearTimeout(press.current.timer);
			press.current = null;
		}
	};

	const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
		finger.current = event.pointerType === "touch";
		if (event.pointerType !== "touch") {
			return;
		}
		cancelPress();
		const at = { opened: false, timer: 0, x: event.clientX, y: event.clientY };
		at.timer = window.setTimeout(() => {
			at.opened = true;
			holdCard();
			handle.open(id);
		}, LONG_PRESS_MS);
		press.current = at;
	};

	const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
		const at = press.current;
		if (
			at &&
			!at.opened &&
			Math.hypot(event.clientX - at.x, event.clientY - at.y) >
				LONG_PRESS_SLOP_PX
		) {
			cancelPress();
		}
	};

	/**
	 * The tap that ends a long press opens the card, not the tile. A short tap
	 * opens it where the tile offers nothing else (#1113).
	 */
	const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
		if (press.current?.opened) {
			event.preventDefault();
			event.stopPropagation();
		} else if (finger.current && opensOnTap(event.currentTarget)) {
			holdCard();
			handle.open(id);
		}
		press.current = null;
	};

	const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
		if (press.current) {
			event.preventDefault();
		}
	};

	const focusProps: ComponentPropsWithRef<"span"> = ownFocus
		? {
				"aria-describedby": ITEM_PREVIEW_ID,
				"aria-label": label ?? plainText(item.name),
				role: "img",
				tabIndex: 0,
			}
		: {};

	return (
		<InItemHover.Provider value>
			<HoverCardPrimitive.Trigger
				{...focusProps}
				closeDelay={CLOSE_DELAY_MS}
				data-item-hover=""
				delay={OPEN_DELAY_MS}
				handle={handle}
				id={id}
				onClickCapture={onClickCapture}
				onContextMenu={onContextMenu}
				onPointerCancel={cancelPress}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={cancelPress}
				payload={item}
				ref={ref}
				render={render}
			/>
		</InItemHover.Provider>
	);
}
