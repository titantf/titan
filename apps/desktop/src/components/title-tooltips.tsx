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
 * see the same markup as before. A hint that changes meanwhile (the TF2 status
 * on PLAY) changes in the bubble too.
 *
 * A button that is off shows its hint too, which says why: index.css lets
 * the pointer reach it. `title=""` is no hint; one that can go away under
 * the pointer ends as that, so it is not put back.
 *
 * A finger has no hover: on an element with `data-hold-tip`, a press and hold
 * shows the hint, and letting go then doesn't press the button.
 */

/** Wait before showing, so moving the pointer across a list doesn't flash. */
export const SHOW_DELAY_MS = 350;
/** Gap between the element and the bubble, and the minimum gap to the window edge. */
const GAP = 6;
const EDGE = 8;

export interface Placement {
	left: number;
	side: "top" | "bottom" | "right";
	top: number;
}

/**
 * Where the bubble goes: centred above the element, below it when there is no
 * room above, and kept inside the window. `prefer: "right"` (an element with
 * `data-tip-side="right"`, such as the sidebar rail's icons) puts it beside
 * the element, vertically centred, while it fits there.
 */
export function placeTip(
	anchor: { top: number; bottom: number; left: number; width: number },
	tip: { width: number; height: number },
	view: { width: number; height: number },
	prefer: "top" | "right" = "top"
): Placement {
	const right = anchor.left + anchor.width + GAP;
	if (prefer === "right" && right + tip.width <= view.width - EDGE) {
		const middle = (anchor.top + anchor.bottom) / 2 - tip.height / 2;
		const top = Math.min(
			Math.max(middle, EDGE),
			Math.max(EDGE, view.height - EDGE - tip.height)
		);
		return { left: right, side: "right", top };
	}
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

/** On an element while its `title` is off (index.css). */
const LIFTED = "data-title-lifted";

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
	el.setAttribute(LIFTED, "");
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
	el.removeAttribute(LIFTED);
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
		// React sets a new `title` on the lifted element: take that one too.
		const changes = new MutationObserver(() => {
			if (!current?.el.hasAttribute("title")) {
				return;
			}
			const { el, lifted: before } = current;
			if (before.addedLabel) {
				el.removeAttribute("aria-label");
			}
			const lifted = liftTitle(el);
			if (!lifted) {
				hide();
				return;
			}
			current = { el, lifted };
			setShown((now) =>
				now?.anchor === el ? { anchor: el, text: lifted.text } : now
			);
		});
		const hide = () => {
			clearTimeout(timer);
			changes.disconnect();
			if (current) {
				restoreTitle(current.el, current.lifted);
			}
			current = null;
			setShown(null);
		};
		// A finger: holding on an element, and whether its hint is up.
		let holding = false;
		let held = false;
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
			changes.observe(el, { attributeFilter: ["title"] });
			timer = setTimeout(() => {
				if (current?.el === el && el.isConnected) {
					held = holding;
					setShown({ anchor: el, text: current.lifted.text });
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
		const down = (event: PointerEvent) => {
			hide();
			held = false;
			const el =
				event.pointerType === "touch" && event.target instanceof Element
					? event.target.closest("[data-hold-tip][title]")
					: null;
			holding = el !== null;
			if (el) {
				arm(el);
			}
		};
		// The click and the long-press menu that end a hold.
		const swallow = (event: Event) => {
			const menu = event.type === "contextmenu";
			if (menu ? holding : held) {
				event.preventDefault();
				event.stopPropagation();
			}
			if (!menu) {
				held = false;
			}
		};
		const focus = (event: FocusEvent) => {
			const el = holding ? null : hintTarget(event.target);
			if (el?.matches(":focus-visible")) {
				arm(el);
			}
		};
		// Scrolling moves the element, so the bubble follows it instead of closing.
		const follow = () => setShown((now) => (now ? { ...now } : now));
		const key = (event: KeyboardEvent) => {
			holding = false;
			if (event.key === "Escape") {
				hide();
			}
		};
		const listeners: [EventTarget, string, EventListener, boolean][] = [
			[document, "pointerover", over as EventListener, true],
			[document, "pointerout", out as EventListener, true],
			[document, "pointerdown", down as EventListener, true],
			[window, "click", swallow, true],
			[window, "contextmenu", swallow, true],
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
		const prefer =
			shown.anchor.getAttribute("data-tip-side") === "right" ? "right" : "top";
		setPlace(
			outOfView
				? null
				: placeTip(anchor, node.getBoundingClientRect(), view, prefer)
		);
	}, [shown]);

	if (!shown) {
		return null;
	}
	return createPortal(
		<div
			className="pointer-events-none fixed z-50 inline-flex w-fit max-w-xs items-center break-words rounded-md bg-foreground px-3 py-1.5 text-background text-xs transition-opacity duration-100 motion-reduce:transition-none"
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
