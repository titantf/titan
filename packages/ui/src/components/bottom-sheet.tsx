"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { closeOnBack } from "@hype/ui/lib/drawer-back";
import {
	KEYBOARD_MIN,
	readViewport,
	type Viewport,
	watchViewport,
} from "@hype/ui/lib/screen-keyboard";
import {
	placeSheet,
	type SheetHeights,
	type SheetStop,
	settleSheet,
	sheetHeights,
	sheetTypingHeight,
} from "@hype/ui/lib/sheet-snap";
import { cn } from "cn";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/*
 * A sheet from the bottom of a phone screen, like Instagram's comments: it
 * opens at half the screen over the page and never grows past that (12 Dec
 * 2026 rule: no page-tall drawers), its list scrolls inside, the handle pulls
 * it down to close, a flick does the same, the backdrop or Esc closes it, and
 * its footer (a composer) stays pinned on top of the keyboard. The page under
 * it keeps its scroll position. Styles: `.bottom-sheet` in sheet-motion.css;
 * stops: lib/sheet-snap.ts.
 *
 * Put a `SheetBody` (scrolls) and optionally a `SheetFooter` inside
 * (sheet-parts.tsx: plain markup, so a list can use them without this file).
 */

export { SheetBody, SheetFooter } from "./sheet-parts";

/** A finger that stopped this long (ms) before letting go was not flicking. */
const STILL_MS = 90;
const INTERACTIVE =
	"a,button,input,textarea,select,label,[role=button],[contenteditable=true]";

/** The visible screen and the keyboard over it, kept current while active. */
function useViewport(active: boolean): Viewport | null {
	const [viewport, setViewport] = useState<Viewport | null>(null);
	useEffect(() => {
		if (!active) {
			return;
		}
		const update = () =>
			setViewport((old) => {
				const next = readViewport();
				return old?.height === next.height && old.keyboard === next.keyboard
					? old
					: next;
			});
		update();
		return watchViewport(update);
	}, [active]);
	return viewport;
}

interface Live {
	heights: SheetHeights;
	/** The visible height the sheet rests at now. */
	rest: number;
	stop: SheetStop;
	typing: boolean;
}

const px = (n: number) => `${Math.round(n)}px`;

/**
 * A finger (or the mouse) on the handle moves the sheet. With pointer events
 * and the handle's own `touch-none`, never with a `touchmove` that can call
 * preventDefault: on a busy page iPadOS 26.0 to 26.3 loses such a touch, and
 * then no page of the tab scrolls until the player changes apps (#2888,
 * WebKit bug 306598).
 */
function attachGestures(
	popup: HTMLElement,
	live: () => Live,
	settle: (to: SheetStop | "closed") => void
): () => void {
	let drag: {
		lastT: number;
		lastY: number;
		pointer: number;
		speed: number;
		startH: number;
		startY: number;
	} | null = null;

	const place = (visible: number) => {
		const { height, shift } = placeSheet(visible, live().heights);
		popup.style.height = px(height);
		popup.style.transform = shift > 0 ? `translateY(${px(shift)})` : "";
	};

	const onDown = (e: PointerEvent) => {
		const target = e.target as Element | null;
		if (
			drag ||
			e.button > 0 ||
			!target?.closest("[data-sheet-drag]") ||
			target.closest(INTERACTIVE)
		) {
			return;
		}
		drag = {
			lastT: e.timeStamp,
			lastY: e.clientY,
			pointer: e.pointerId,
			speed: 0,
			startH: live().rest,
			startY: e.clientY,
		};
		popup.setPointerCapture(e.pointerId);
		popup.style.transition = "none";
	};

	const onMove = (e: PointerEvent) => {
		if (e.pointerId !== drag?.pointer) {
			return;
		}
		const dt = Math.max(1, e.timeStamp - drag.lastT);
		drag.speed = (e.clientY - drag.lastY) / dt;
		drag.lastY = e.clientY;
		drag.lastT = e.timeStamp;
		place(drag.startH - (e.clientY - drag.startY));
	};

	const onEnd = (e: PointerEvent) => {
		if (e.pointerId !== drag?.pointer) {
			return;
		}
		const done = drag;
		drag = null;
		const speed = e.timeStamp - done.lastT > STILL_MS ? 0 : done.speed;
		const to = settleSheet(
			done.startH - (done.lastY - done.startY),
			speed,
			live().heights
		);
		popup.style.transition = "";
		if (to === "closed") {
			// Slide on down from where the finger let go.
			popup.style.transform = "translateY(calc(100% + var(--sheet-kb, 0px)))";
		} else {
			popup.style.transform = "";
			popup.style.height = px(live().heights[to]);
		}
		settle(to);
	};

	popup.addEventListener("pointerdown", onDown);
	popup.addEventListener("pointermove", onMove);
	popup.addEventListener("pointerup", onEnd);
	popup.addEventListener("pointercancel", onEnd);
	return () => {
		popup.removeEventListener("pointerdown", onDown);
		popup.removeEventListener("pointermove", onMove);
		popup.removeEventListener("pointerup", onEnd);
		popup.removeEventListener("pointercancel", onEnd);
	};
}

export function BottomSheet({
	open,
	onOpenChange,
	title,
	aside,
	actions,
	children,
	className,
	finalFocus,
	initialFocus,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The sheet's name, centred under the handle. */
	title: ReactNode;
	/** Shown after the title (a count). */
	aside?: ReactNode;
	/** Buttons beside the title, which then sits on the left as a heading. */
	actions?: ReactNode;
	/** A `SheetBody`, then optionally a `SheetFooter`. */
	children: ReactNode;
	className?: string;
	finalFocus?: DialogPrimitive.Popup.Props["finalFocus"];
	initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
}) {
	const viewport = useViewport(open);
	const [stop, setStop] = useState<SheetStop>("half");
	const typing = (viewport?.keyboard ?? 0) > KEYBOARD_MIN;
	// A closed sheet does not ask: reading the window's height makes the browser
	// lay the whole page out, in the middle of the render (#1459).
	const screen =
		viewport?.height ??
		(open && typeof window !== "undefined" ? window.innerHeight : 0);
	const heights = sheetHeights(screen);
	// With the keyboard up the sheet takes all the room that is left.
	const rest = typing ? sheetTypingHeight(screen) : heights[stop];
	const live = useRef<Live>({ heights, rest, stop, typing });
	live.current = { heights, rest, stop, typing };

	const close = useCallback(() => {
		setStop("half");
		onOpenChange(false);
	}, [onOpenChange]);
	const closeRef = useRef(close);
	closeRef.current = close;

	const popup = useRef<HTMLDivElement | null>(null);
	const detach = useRef<(() => void) | null>(null);
	const setPopup = useCallback((el: HTMLDivElement | null) => {
		detach.current?.();
		detach.current = null;
		popup.current = el;
		if (!el) {
			return;
		}
		el.style.height = px(live.current.rest);
		const offBack = closeOnBack(el, () => closeRef.current());
		const offGestures = attachGestures(
			el,
			() => live.current,
			(to) => {
				if (to === "closed") {
					closeRef.current();
					return;
				}
				if (live.current.typing && to === "half") {
					// Pulled down while typing: the keyboard goes first.
					(document.activeElement as HTMLElement | null)?.blur();
				}
				setStop(to);
			}
		);
		detach.current = () => {
			offBack();
			offGestures();
		};
	}, []);

	useLayoutEffect(() => {
		const el = popup.current;
		if (el && !el.style.transform) {
			el.style.height = px(rest);
		}
	}, [rest]);

	return (
		<DialogPrimitive.Root
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			open={open}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop
					className="motion-backdrop fixed inset-0 isolate z-50 bg-black/40"
					data-slot="sheet-backdrop"
					// Over another window too: only its own backdrop closes a window.
					forceRender
				/>
				<DialogPrimitive.Popup
					className={cn(
						"fixed inset-x-0 bottom-sheet z-50 mx-auto flex w-[calc(100%-2*var(--sheet-gap))] md:max-w-xl flex-col overflow-hidden rounded-(--sheet-radius) bg-popover text-popover-foreground shadow-[0_-12px_40px_-16px_rgb(0_0_0/0.35)] outline-none",
						className
					)}
					data-keyboard={typing ? "" : undefined}
					data-slot="bottom-sheet"
					data-stop={typing ? "full" : stop}
					finalFocus={finalFocus}
					initialFocus={initialFocus}
					ref={setPopup}
					style={{ "--sheet-kb": px(viewport?.keyboard ?? 0) } as CSSProperties}
				>
					<div
						className={cn(
							"relative flex min-h-11 shrink-0 cursor-grab touch-none select-none flex-col items-center pt-2 pb-2 active:cursor-grabbing",
							actions ? "px-4" : "px-12"
						)}
						data-sheet-drag=""
					>
						<span
							aria-hidden="true"
							className="h-1 w-10 rounded-full bg-foreground/20"
						/>
						<div
							className={cn(
								"mt-3 flex items-center",
								actions && "w-full justify-between gap-3"
							)}
						>
							<DialogPrimitive.Title
								className={cn(
									"flex items-baseline gap-1.5",
									actions
										? "min-w-0 pl-2 font-display font-extrabold text-base uppercase leading-tight"
										: "font-semibold text-[15px]"
								)}
							>
								{title}
								{aside}
							</DialogPrimitive.Title>
							{actions ? (
								<div className="flex shrink-0 items-center gap-2">
									{actions}
								</div>
							) : null}
						</div>
						{/* Seen only while the keyboard is on it: fingers pull the handle. */}
						<span className="absolute top-2 right-3 z-10">
							<DialogPrimitive.Close className="sr-only rounded-full outline-none focus-visible:not-sr-only focus-visible:ring-2 focus-visible:ring-ring">
								<span className="block rounded-full bg-popover px-3 py-1 font-medium text-popover-foreground text-sm">
									Close
								</span>
							</DialogPrimitive.Close>
						</span>
					</div>
					{children}
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}
