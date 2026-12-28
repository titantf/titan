"use client";

import { cn } from "cn";
import { type ReactNode, useEffect, useRef } from "react";
import { closeOnBack } from "../lib/drawer-back";
import { PHONE_QUERY } from "../lib/phone";
import {
	KEYBOARD_MIN,
	readViewport,
	watchViewport,
} from "../lib/screen-keyboard";
import { sheetTypingHeight } from "../lib/sheet-snap";

/**
 * The credenza part of the dialogs (as in Ryu's dialog.tsx): on a phone
 * every dialog is a drawer from the bottom of the screen (styles in
 * drawer-phone.css, `.drawer-on-phone`). This is its handle. Pulling the handle or
 * the dialog's header down follows the finger, and letting go far or fast
 * enough closes the dialog, like a native sheet. Hidden from the phone width
 * (lib/phone.ts) up.
 *
 * `onDismiss` closes the dialog, also for Back on an Android phone
 * (lib/drawer-back.ts). A tap outside is the window's own (#4582).
 *
 * `children` (the dialog's close button) sit at the handle's right end: the
 * handle stays pinned while the drawer's content scrolls, so they stay in
 * reach (drawer-phone.css, `.drawer-on-phone`).
 *
 * The handle also lifts its drawer onto the on-screen keyboard (#2887): typing
 * in a picker's search left what it found behind the keyboard.
 */
export function DrawerGrip({
	onDismiss,
	children,
	className,
}: {
	/** Gets the drawer it pulled. */
	onDismiss: (popup: HTMLElement) => void;
	children?: ReactNode;
	className?: string;
}) {
	const grip = useRef<HTMLDivElement>(null);
	const dismiss = useRef(onDismiss);
	dismiss.current = onDismiss;

	// The header is solid only while content is under it (drawer-phone.css).
	useEffect(() => {
		const popup = grip.current?.parentElement;
		if (!popup) {
			return;
		}
		const mark = () =>
			popup.toggleAttribute("data-scrolled", popup.scrollTop > 0);
		mark();
		popup.addEventListener("scroll", mark, { passive: true });
		return () => popup.removeEventListener("scroll", mark);
	}, []);

	useEffect(() => {
		const popup = grip.current?.parentElement;
		if (!popup) {
			return;
		}
		const close = () => dismiss.current(popup);
		const offSwipe = attachSwipe(popup, grip.current, close);
		const offBack = closeOnBack(popup, close);
		return () => {
			offSwipe();
			offBack();
		};
	}, []);

	useEffect(() => {
		const popup = grip.current?.parentElement;
		return popup ? liftOntoKeyboard(popup) : undefined;
	}, []);

	return (
		<div
			className={cn(
				"drawer-grip sticky top-0 z-10 -mt-2 -mb-2 flex h-6 w-28 cursor-grab touch-none justify-self-center pt-1 md:hidden",
				className
			)}
			ref={grip}
		>
			<span
				aria-hidden="true"
				className="mx-auto h-1.5 w-12 rounded-full bg-muted-foreground/30"
			/>
			{children}
		</div>
	);
}

/** Tells the drawer's styles how high the keyboard is and what room is left. */
function liftOntoKeyboard(popup: HTMLElement): () => void {
	const update = () => {
		const { height, keyboard } = readViewport();
		const typing = keyboard > KEYBOARD_MIN;
		popup.toggleAttribute("data-keyboard", typing);
		if (typing) {
			popup.style.setProperty("--sheet-kb", `${keyboard}px`);
			popup.style.setProperty("--sheet-room", `${sheetTypingHeight(height)}px`);
		} else {
			popup.style.removeProperty("--sheet-kb");
			popup.style.removeProperty("--sheet-room");
		}
	};
	// A drawer opened from a field finds the keyboard up already. Else it does
	// not ask: reading the window's height lays the whole page out (#1459).
	if (
		document.activeElement?.matches("input,textarea,[contenteditable=true]")
	) {
		update();
	}
	return watchViewport(update);
}

/** Pulled this far (px), or flicked this fast (px/ms), it closes. */
const CLOSE_DISTANCE = 96;
const CLOSE_SPEED = 0.55;
const INTERACTIVE =
	"a,button,input,textarea,select,label,[role=button],[contenteditable=true]";

function attachSwipe(
	popup: HTMLElement,
	grip: HTMLElement | null,
	close: () => void
): () => void {
	let startY = 0;
	let lastY = 0;
	let lastT = 0;
	let speed = 0;
	let pointer: number | null = null;

	const canStart = (e: PointerEvent) => {
		if (!window.matchMedia(PHONE_QUERY).matches || e.button > 0) {
			return false;
		}
		const target = e.target as Element | null;
		if (!target) {
			return false;
		}
		if (grip?.contains(target)) {
			// The close button on the handle is pressed, not pulled.
			return !target.closest(INTERACTIVE);
		}
		// The header pulls too, while the content is scrolled to its top.
		return (
			popup.scrollTop <= 0 &&
			Boolean(target.closest('[data-slot$="-header"]')) &&
			!target.closest(INTERACTIVE)
		);
	};

	const onDown = (e: PointerEvent) => {
		if (!canStart(e)) {
			return;
		}
		pointer = e.pointerId;
		startY = e.clientY;
		lastY = e.clientY;
		lastT = e.timeStamp;
		speed = 0;
		popup.setPointerCapture(e.pointerId);
		popup.style.transition = "none";
	};
	const onMove = (e: PointerEvent) => {
		if (e.pointerId !== pointer) {
			return;
		}
		const dy = Math.max(0, e.clientY - startY);
		const dt = Math.max(1, e.timeStamp - lastT);
		speed = (e.clientY - lastY) / dt;
		lastY = e.clientY;
		lastT = e.timeStamp;
		popup.style.transform = `translateY(${dy}px)`;
	};
	const onUp = (e: PointerEvent) => {
		if (e.pointerId !== pointer) {
			return;
		}
		pointer = null;
		const dy = Math.max(0, e.clientY - startY);
		if (popup.hasPointerCapture(e.pointerId)) {
			popup.releasePointerCapture(e.pointerId);
		}
		// Hand the position back to the styles in the same frame: a close
		// slides on from where the finger let go, a keep springs back up.
		popup.style.transition = "";
		popup.style.transform = "";
		if (dy > CLOSE_DISTANCE || (dy > 12 && speed > CLOSE_SPEED)) {
			close();
		}
	};

	popup.addEventListener("pointerdown", onDown);
	popup.addEventListener("pointermove", onMove);
	popup.addEventListener("pointerup", onUp);
	popup.addEventListener("pointercancel", onUp);
	return () => {
		popup.removeEventListener("pointerdown", onDown);
		popup.removeEventListener("pointermove", onMove);
		popup.removeEventListener("pointerup", onUp);
		popup.removeEventListener("pointercancel", onUp);
	};
}
