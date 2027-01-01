"use client";

import { type MouseEvent, type PointerEvent, useEffect, useRef } from "react";
import { haptic } from "@/lib/haptics";

/** Shorter than the phone's own long press, longer than a slow tap. */
const HOLD_MS = 400;
/** A finger that moves this far is scrolling. */
const SLOP = 10;

/** No text menu and no double-tap zoom on a button that is held. */
export const HOLD_LOOK =
	"touch-manipulation select-none [-webkit-touch-callout:none]";

/**
 * Press and hold on a button, by finger and by mouse (#6345). A tap stays a
 * tap. A finger that starts to scroll holds nothing, and letting go after a
 * hold does not press the button as well. Where `on` is false it does nothing;
 * without `onHold` (it is not known yet who looks) a hold opens nothing.
 */
export function usePressHold(
	on: boolean,
	onHold: ((at: HTMLElement) => void) | undefined
) {
	const open = useRef(onHold);
	const timer = useRef<number | undefined>(undefined);
	const from = useRef({ x: 0, y: 0 });
	const phase = useRef<"held" | "idle" | "new" | "pressed">("new");
	useEffect(() => {
		open.current = onHold;
	}, [onHold]);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	if (!on) {
		return;
	}
	const stop = () => {
		window.clearTimeout(timer.current);
		if (phase.current === "pressed") {
			phase.current = "idle";
		}
	};
	return {
		onClickCapture: (event: MouseEvent<HTMLElement>) => {
			// Pressed while the page was still loading: only the end is seen. It
			// may have been a hold, and that must not like the post. A click by a
			// key or a screen reader has no pointer, and always counts.
			const { pointerType } = event.nativeEvent as globalThis.PointerEvent;
			const early = phase.current === "new" && Boolean(pointerType);
			const held = early || phase.current === "held";
			phase.current = "idle";
			if (held && event.detail !== 0) {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		onContextMenu: (event: MouseEvent<HTMLElement>) => {
			if (phase.current === "held" || phase.current === "pressed") {
				event.preventDefault();
			}
		},
		onPointerCancel: stop,
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			stop();
			phase.current = "idle";
			if (!event.isPrimary || event.button !== 0) {
				return;
			}
			const button = event.currentTarget;
			from.current = { x: event.clientX, y: event.clientY };
			phase.current = "pressed";
			timer.current = window.setTimeout(() => {
				phase.current = "held";
				if (open.current) {
					haptic();
					open.current(button);
				}
			}, HOLD_MS);
		},
		onPointerLeave: stop,
		onPointerMove: (event: PointerEvent<HTMLElement>) => {
			const { x, y } = from.current;
			if (Math.hypot(event.clientX - x, event.clientY - y) > SLOP) {
				stop();
			}
		},
		onPointerUp: stop,
	};
}

export type HoldProps = ReturnType<typeof usePressHold>;
