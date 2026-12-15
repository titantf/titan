import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Draws every `title` hint in the launcher as the app's own tooltip (the look
 * of `@hype/ui` TooltipContent) instead of the grey Windows system box.
 *
 * Mounted once. While the pointer (or keyboard focus) is on an element with a
 * `title`, the attribute is lifted off so the system tooltip never appears
 * (it waits about half a second), and this bubble shows the text. When the
 * pointer leaves, the `title` goes back, so the DOM, tests and screen readers
 * see the same markup as before.
 */

/** Wait before showing, so moving the pointer across a list doesn't flash. */
export const SHOW_DELAY_MS = 350;
/** Gap between the element and the bubble, and the minimum gap to the window edge. */
const GAP = 6;
const EDGE = 8;

export interface Placement {
	left: number;
	side: "top" | "bottom";
	top: number;
}

/**
 * Where the bubble goes: centred above the element, below it when there is no
 * room above, and kept inside the window.
 */
export function placeTip(
	anchor: { top: number; bottom: number; left: number; width: number },
	tip: { width: number; height: number },
	view: { width: number; height: number }
): Placement {
	const above = anchor.top - GAP - tip.height;
	const side = above >= EDGE ? "top" : "bottom";
	const top = side === "top" ? above : anchor.bottom + GAP;
	const centred = anchor.left + anchor.width / 2 - tip.width / 2;
	const left = Math.min(
		Math.max(centred, EDGE),
		Math.max(EDGE, view.width - EDGE - tip.width)
	);
	return { left, side, top };
}

/** The Element members used here (kept small so tests need no DOM). */
type Attrs = Pick<
	Element,
	"getAttribute" | "hasAttribute" | "removeAttribute" | "setAttribute"
> & { textContent: string | null };

/** A lifted `title`, with what is needed to put it back. */
export interface Lifted {
	addedLabel: boolean;
	text: string;
}

/**
 * Takes `title` off `el` so the system tooltip can't show. Icon-only
 * elements get the text as `aria-label` meanwhile, so they keep a name.
 * Returns null when there is no hint to show.
 */
export function liftTitle(el: Attrs): Lifted | null {
	const text = el.getAttribute("title");
	if (text === null || text.trim() === "") {
		return null;
	}
	el.removeAttribute("title");
	const named =
		el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby");
	const addedLabel = !named && (el.textContent ?? "").trim() === "";
	if (addedLabel) {
		el.setAttribute("aria-label", text);
	}
	return { addedLabel, text };
}

/** Undoes `liftTitle`, unless React set a new `title` in the meantime. */
export function restoreTitle(el: Attrs, lifted: Lifted) {
	if (!el.hasAttribute("title")) {
		el.setAttribute("title", lifted.text);
	}
	if (lifted.addedLabel && el.getAttribute("aria-label") === lifted.text) {
		el.removeAttribute("aria-label");
	}
}

function hintTarget(node: EventTarget | null): Element | null {
	if (!(node instanceof Element)) {
		return null;
	}
	return node.closest("[title]");
}

interface Shown {
	anchor: Element;
	text: string;
}

export function TitleTooltips() {
	const [shown, setShown] = useState<Shown | null>(null);
	const [place, setPlace] = useState<Placement | null>(null);
	const bubble = useRef<HTMLDivElement>(null);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let current: { el: Element; lifted: Lifted } | null = null;
		const hide = () => {
			clearTimeout(timer);
			if (current) {
				restoreTitle(current.el, current.lifted);
			}
			current = null;
			setShown(null);
		};
		const arm = (el: Element) => {
			if (current?.el === el) {
				return;
			}
			hide();
			const lifted = liftTitle(el);
			if (!lifted) {
				return;
			}
			current = { el, lifted };
			timer = setTimeout(() => {
				if (current?.el === el && el.isConnected) {
					setShown({ anchor: el, text: lifted.text });
				}
			}, SHOW_DELAY_MS);
		};
		const insideCurrent = (node: EventTarget | null) =>
			current !== null && node instanceof Node && current.el.contains(node);
		const over = (event: PointerEvent) => {
			if (event.pointerType === "touch" || insideCurrent(event.target)) {
				return;
			}
			const el = hintTarget(event.target);
			if (el) {
				arm(el);
			} else {
				hide();
			}
		};
		const out = (event: PointerEvent) => {
			if (current && !insideCurrent(event.relatedTarget)) {
				hide();
			}
		};
		const focus = (event: FocusEvent) => {
			const el = hintTarget(event.target);
			if (el?.matches(":focus-visible")) {
				arm(el);
			}
		};
		// Scrolling moves the element, so the bubble follows it instead of closing.
		const follow = () => setShown((now) => (now ? { ...now } : now));
		const key = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				hide();
			}
		};
		const listeners: [EventTarget, string, EventListener, boolean][] = [
			[document, "pointerover", over as EventListener, true],
			[document, "pointerout", out as EventListener, true],
			[document, "pointerdown", hide, true],
			[document, "focusin", focus as EventListener, true],
			[document, "focusout", hide, true],
			[document, "keydown", key as EventListener, true],
			[window, "scroll", follow, true],
			[window, "blur", hide, false],
		];
		for (const [target, type, fn, capture] of listeners) {
			target.addEventListener(type, fn, capture);
		}
		return () => {
			hide();
			for (const [target, type, fn, capture] of listeners) {
				target.removeEventListener(type, fn, capture);
			}
		};
	}, []);

	useLayoutEffect(() => {
		const node = bubble.current;
		if (!(shown && node)) {
			setPlace(null);
			return;
		}
		const anchor = shown.anchor.getBoundingClientRect();
		const view = { height: window.innerHeight, width: window.innerWidth };
		const outOfView =
			!shown.anchor.isConnected ||
			anchor.bottom <= 0 ||
			anchor.top >= view.height;
		setPlace(
			outOfView ? null : placeTip(anchor, node.getBoundingClientRect(), view)
		);
	}, [shown]);

	if (!shown) {
		return null;
	}
	return createPortal(
		<div
			className="bg-foreground text-background pointer-events-none fixed z-50 inline-flex w-fit max-w-xs items-center rounded-md px-3 py-1.5 text-xs break-words transition-opacity duration-100 motion-reduce:transition-none"
			data-side={place?.side}
			data-slot="tooltip-content"
			ref={bubble}
			role="tooltip"
			style={{
				left: place?.left ?? 0,
				opacity: place ? 1 : 0,
				top: place?.top ?? 0,
			}}
		>
			{shown.text}
		</div>,
		document.body
	);
}
