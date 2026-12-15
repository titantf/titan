"use client";

// The item preview on hover: one shared card for every item picture on the
// page (a hover card handle; each picture passes its item as the payload).
// Opens on mouse hover, on keyboard focus (of the picture, or of the button
// or link the picture sits in) and on a long press on touch screens. Escape,
// moving away, a tap outside or losing focus close it. The focused element
// points at the card with aria-describedby while it is open.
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

import { itemPreviewHandle as handle, ITEM_PREVIEW_ID } from "./handle";
import type { PreviewItem } from "./preview-data";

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
	item: PreviewItem;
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
		const host = self ? el : el.parentElement?.closest<HTMLElement>(FOCUS_HOST);
		if (!host) {
			// Hidden from assistive tech (decorative copies, toasts): no Tab stop.
			setOwnFocus(!el.closest('[aria-hidden="true"]'));
			return;
		}
		setOwnFocus(false);
		// Only a card that keyboard focus opened closes when focus leaves. A
		// tap on a tile focuses its link too, and a later tap on the card's
		// own play button must not close the card it sits in.
		let openedByFocus = false;
		const onFocus = () => {
			if (host.matches(":focus-visible")) {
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
		return () => {
			host.removeEventListener("focus", onFocus);
			host.removeEventListener("blur", onBlur);
			removeDescribedBy(host);
		};
	}, [id]);

	useEffect(
		() => () => {
			if (press.current) {
				window.clearTimeout(press.current.timer);
			}
		},
		[]
	);

	const cancelPress = () => {
		if (press.current && !press.current.opened) {
			window.clearTimeout(press.current.timer);
			press.current = null;
		}
	};

	const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
		if (event.pointerType !== "touch") {
			return;
		}
		cancelPress();
		const at = { opened: false, timer: 0, x: event.clientX, y: event.clientY };
		at.timer = window.setTimeout(() => {
			at.opened = true;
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

	/** The tap that ends a long press opens the card, not the tile. */
	const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
		if (press.current?.opened) {
			event.preventDefault();
			event.stopPropagation();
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
