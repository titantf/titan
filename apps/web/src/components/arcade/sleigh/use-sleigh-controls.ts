"use client";

/**
 * How the sleigh is flown. A mouse points at where it should go; the left
 * button drops a present and the right one coal. A finger drags it from
 * wherever it touches, and a tap drops a present. The keys work next to both.
 */
import { SLEIGH } from "@hype/contracts/sleigh-rules";
import {
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useRef,
} from "react";

import { type Finger, steeringFinger, withoutFinger } from "./sleigh-finger";
import { aimAtSpot } from "./sleigh-loop";
import type { SleighPlay } from "./use-sleigh";

/** The street a mouse reaches from edge to edge, in metres. */
const MOUSE = { high: 8.4, wide: 21 } as const;
/** A finger across the whole picture steers this far. */
const DRAG = { high: 11, wide: 24 } as const;
/** A touch this short and this still is a tap. */
const TAP = { ms: 230, px: 12 } as const;

const STEER_KEYS: Readonly<Record<string, readonly [number, number]>> = {
	ArrowDown: [0, -1],
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, 1],
	KeyA: [-1, 0],
	KeyD: [1, 0],
	KeyS: [0, -1],
	KeyW: [0, 1],
};
const PAUSE_KEYS: ReadonlySet<string> = new Set(["Escape", "KeyP"]);
const COAL_KEYS: ReadonlySet<string> = new Set(["KeyE", "KeyF"]);

/** Where a mouse at this share of the picture points, in metres. */
export const spotAt = (across: number, down: number) => ({
	x: (across - 0.5) * MOUSE.wide,
	y: SLEIGH.reach.high + 0.4 - down * MOUSE.high,
});

const typing = (target: EventTarget | null) =>
	target instanceof HTMLElement &&
	target.closest("input, textarea, select, [contenteditable=true]") !== null;

export function useSleighControls(play: SleighPlay) {
	const { flight, pause, paused, result, screen, throwNow } = play;
	const finger = useRef<Finger | null>(null);
	const flying = screen === "flying" && result === null;

	useEffect(() => {
		if (!flying) {
			return;
		}
		const held = new Set<string>();
		const steer = () => {
			const own = flight.current;
			if (own) {
				const all = [...held].map((code) => STEER_KEYS[code] ?? [0, 0]);
				own.keys.x = Math.sign(all.reduce((sum, [x]) => sum + x, 0));
				own.keys.y = Math.sign(all.reduce((sum, [, y]) => sum + y, 0));
			}
		};
		const act = (code: string): boolean => {
			if (PAUSE_KEYS.has(code)) {
				pause(!paused);
			} else if (paused) {
				return false;
			} else if (code === "Space") {
				throwNow("present");
			} else if (COAL_KEYS.has(code)) {
				throwNow("coal");
			} else {
				return false;
			}
			return true;
		};
		const down = (event: KeyboardEvent) => {
			const { code } = event;
			if (
				event.altKey ||
				event.ctrlKey ||
				event.metaKey ||
				typing(event.target)
			) {
				return;
			}
			if (STEER_KEYS[code] && !paused) {
				event.preventDefault();
				held.add(code);
				steer();
			} else if (event.repeat ? code === "Space" && !paused : act(code)) {
				event.preventDefault();
			}
		};
		const up = (event: KeyboardEvent) => {
			held.delete(event.code);
			steer();
		};
		const drop = () => {
			held.clear();
			steer();
		};
		window.addEventListener("keydown", down);
		window.addEventListener("keyup", up);
		window.addEventListener("blur", drop);
		return () => {
			window.removeEventListener("keydown", down);
			window.removeEventListener("keyup", up);
			window.removeEventListener("blur", drop);
			drop();
		};
	}, [flight, flying, pause, paused, throwNow]);

	const point = (event: ReactPointerEvent<HTMLElement>) => {
		const own = flight.current;
		if (!(flying && own)) {
			return;
		}
		const box = event.currentTarget.getBoundingClientRect();
		if (event.pointerType !== "touch") {
			const spot = spotAt(
				(event.clientX - box.left) / box.width,
				(event.clientY - box.top) / box.height
			);
			aimAtSpot(own, spot.x, spot.y);
			return;
		}
		const touch = steeringFinger(finger.current, own);
		if (touch?.id !== event.pointerId) {
			return;
		}
		const right = event.clientX - touch.x;
		const up = touch.y - event.clientY;
		touch.moved ||=
			Math.hypot(event.clientX - touch.down.x, event.clientY - touch.down.y) >
			TAP.px;
		// A tall screen steers as far with the same thumb as a wide one.
		const wide = Math.min(box.width, 620);
		aimAtSpot(
			own,
			touch.from.x + (right / wide) * DRAG.wide,
			touch.from.y + (up / wide) * DRAG.high * 1.4
		);
		// Turning round at the edge of the street answers at once.
		touch.from = { ...own.aim };
		touch.x = event.clientX;
		touch.y = event.clientY;
	};

	return {
		onContextMenu: (event: { preventDefault: () => void }) => {
			if (flying) {
				event.preventDefault();
			}
		},
		onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => {
			finger.current = withoutFinger(finger.current, event.pointerId);
		},
		onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
			const own = flight.current;
			if (!(flying && own) || paused) {
				return;
			}
			if (event.pointerType !== "touch") {
				point(event);
				throwNow(event.button === 2 ? "coal" : "present");
				return;
			}
			if (steeringFinger(finger.current, own)) {
				// A second finger on the picture drops too.
				throwNow("present");
				return;
			}
			event.currentTarget.setPointerCapture(event.pointerId);
			finger.current = {
				at: event.timeStamp,
				down: { x: event.clientX, y: event.clientY },
				flight: own,
				from: { ...own.aim },
				id: event.pointerId,
				moved: false,
				x: event.clientX,
				y: event.clientY,
			};
		},
		onPointerMove: point,
		onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
			const touch = finger.current;
			if (touch?.id !== event.pointerId) {
				return;
			}
			finger.current = withoutFinger(touch, event.pointerId);
			if (!touch.moved && event.timeStamp - touch.at < TAP.ms) {
				throwNow("present");
			}
		},
	};
}
