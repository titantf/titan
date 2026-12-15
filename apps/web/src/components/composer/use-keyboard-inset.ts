"use client";

import { useEffect, useState } from "react";

/** A keyboard is up when it covers more than this (px), as in bottom-sheet. */
const KEYBOARD_MIN = 80;

export interface KeyboardInset {
	/** How much of the window the on-screen keyboard covers (px), else 0. */
	keyboard: number;
	/** Height of the part of the page that shows (px). */
	visible: number;
}

const NONE: KeyboardInset = { keyboard: 0, visible: 0 };

function read(): KeyboardInset {
	const vv = window.visualViewport;
	if (!vv) {
		return NONE;
	}
	const covered = Math.round(window.innerHeight - vv.height - vv.offsetTop);
	return covered > KEYBOARD_MIN
		? { keyboard: covered, visible: Math.round(vv.height) }
		: NONE;
}

/**
 * The phone keyboard under the floating composer, read only while `active`
 * (the bar has the focus): a pinch zoom on a desktop also shrinks the visual
 * viewport, and must not lift the bar.
 */
export function useKeyboardInset(active: boolean): KeyboardInset {
	const [inset, setInset] = useState<KeyboardInset>(NONE);
	useEffect(() => {
		if (!active) {
			setInset(NONE);
			return;
		}
		const update = () =>
			setInset((old) => {
				const next = read();
				return old.keyboard === next.keyboard && old.visible === next.visible
					? old
					: next;
			});
		update();
		const vv = window.visualViewport;
		vv?.addEventListener("resize", update);
		vv?.addEventListener("scroll", update);
		return () => {
			vv?.removeEventListener("resize", update);
			vv?.removeEventListener("scroll", update);
		};
	}, [active]);
	return inset;
}
