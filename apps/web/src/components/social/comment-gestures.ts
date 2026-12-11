"use client";

import type { MouseEvent, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";

/** A press held this long (ms) on a touch screen opens the comment's menu. */
const LONG_PRESS_MS = 450;
/** A finger that moves this far (px) is scrolling, not pressing. */
const PRESS_SLOP = 10;
/** Movement (px) before the gesture picks an axis. */
const AXIS_LOCK = 8;
/** Elements where a press is the element's own (a link, a button, a field). */
const PRESSABLE = "a,button,[contenteditable=true],input,textarea";

/** How far (px) a comment slides right before letting go answers it. */
export const SWIPE_REPLY = 56;
/** Past this the comment follows the finger only a little, like a rubber band. */
export const SWIPE_MAX = 80;

/** How far the comment moves for a finger that moved `dx` to the right. */
export function swipeOffset(dx: number): number {
	if (dx <= 0) {
		return 0;
	}
	if (dx <= SWIPE_MAX) {
		return dx;
	}
	return SWIPE_MAX + (dx - SWIPE_MAX) * 0.15;
}

/** A move goes sideways (a swipe) only when it is clearly more across than down. */
export function swipeAxis(dx: number, dy: number): "x" | "y" | null {
	if (Math.max(Math.abs(dx), Math.abs(dy)) <= AXIS_LOCK) {
		return null;
	}
	return dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
}

/**
 * Touch gestures on a comment, the same as Update Night's replies and as on
 * Instagram and Threads: hold it to open its menu, or slide it right to answer
 * it. Only fingers count; a mouse keeps the plain buttons. Up and down moves
 * stay with the scrolling list.
 */
export function useCommentGestures({
	canSwipe,
	onLongPress,
	onSwipe,
}: {
	canSwipe: boolean;
	onLongPress: () => void;
	onSwipe: () => void;
}) {
	const [offset, setOffset] = useState(0);
	const start = useRef<{ x: number; y: number } | null>(null);
	const axis = useRef<"x" | "y" | null>(null);
	const timer = useRef<number | undefined>(undefined);
	/** The long press fired, or the comment was swiped: the lift is no tap. */
	const handled = useRef<boolean>(false);
	const armed = useRef<boolean>(false);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const reset = () => {
		window.clearTimeout(timer.current);
		start.current = null;
		axis.current = null;
		armed.current = false;
		setOffset(0);
	};

	const handlers = {
		onClickCapture: (e: MouseEvent<HTMLElement>) => {
			if (handled.current) {
				e.preventDefault();
				e.stopPropagation();
				handled.current = false;
			}
		},
		onContextMenu: (e: MouseEvent<HTMLElement>) => {
			// The long press already opened the menu: not the browser's too.
			if (start.current || handled.current) {
				e.preventDefault();
			}
		},
		onPointerCancel: reset,
		onPointerDown: (e: PointerEvent<HTMLElement>) => {
			handled.current = false;
			const target = e.target as Element;
			if (
				e.pointerType !== "touch" ||
				target.closest("[contenteditable=true],input,textarea")
			) {
				return;
			}
			start.current = { x: e.clientX, y: e.clientY };
			axis.current = null;
			window.clearTimeout(timer.current);
			// A link or button keeps its own press; the swipe still works there.
			if (target.closest(PRESSABLE)) {
				return;
			}
			timer.current = window.setTimeout(() => {
				handled.current = true;
				haptic();
				onLongPress();
			}, LONG_PRESS_MS);
		},
		onPointerMove: (e: PointerEvent<HTMLElement>) => {
			const from = start.current;
			if (!from || e.pointerType !== "touch") {
				return;
			}
			const dx = e.clientX - from.x;
			const dy = e.clientY - from.y;
			if (Math.hypot(dx, dy) > PRESS_SLOP) {
				window.clearTimeout(timer.current);
			}
			axis.current ??= swipeAxis(dx, dy);
			if (!canSwipe || axis.current !== "x" || handled.current) {
				return;
			}
			const next = swipeOffset(dx);
			const past = next >= SWIPE_REPLY;
			if (past && !armed.current) {
				haptic();
			}
			armed.current = past;
			setOffset(next);
		},
		onPointerUp: () => {
			const swiped = axis.current === "x" && canSwipe;
			const answer = swiped && armed.current;
			if (swiped) {
				handled.current = true;
			}
			reset();
			if (answer) {
				onSwipe();
			}
		},
	};

	return { armed: offset >= SWIPE_REPLY, handlers, offset };
}
