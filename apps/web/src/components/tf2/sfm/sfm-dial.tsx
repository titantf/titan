"use client";

// The turn dial: the merc seen from above, the film's camera at the bottom
// of the ring. Drag round it and he turns the same way on the stage; the
// arrow keys turn him a step, Home faces him into the lens.

import { normalizeFacing, TURN_STEP } from "@hype/tf-stage";
import type { KeyboardEvent, PointerEvent } from "react";
import { useRef } from "react";

import { facingDegrees } from "./sfm-mark";

/** His turn for a pointer on the dial: straight down is into the lens,
 * to the right is the right of the frame. */
function facingAt(
	dial: HTMLElement,
	event: { clientX: number; clientY: number },
	cameraSide: number
): number {
	const box = dial.getBoundingClientRect();
	const dx = event.clientX - (box.left + box.width / 2);
	const dy = event.clientY - (box.top + box.height / 2);
	return normalizeFacing(Math.atan2(dx, dy) + cameraSide);
}

export function SfmDial({
	cameraSide,
	disabled,
	facing,
	onTurn,
}: {
	/** The way round him the shot's camera stands, in radians. */
	cameraSide: number;
	disabled: boolean;
	facing: number;
	/** `done` is false while the dial is still held. */
	onTurn: (facing: number, done: boolean) => void;
}) {
	const held = useRef<boolean>(false);
	// Seen from above with the camera below: a turn to the frame's right
	// swings the arrow anticlockwise.
	const swing = (-(facing - cameraSide) * 180) / Math.PI;

	function onPointerDown(event: PointerEvent<HTMLDivElement>) {
		if (disabled || event.button !== 0) {
			return;
		}
		held.current = true;
		event.currentTarget.setPointerCapture(event.pointerId);
		onTurn(facingAt(event.currentTarget, event, cameraSide), false);
	}

	function onPointerMove(event: PointerEvent<HTMLDivElement>) {
		if (held.current) {
			onTurn(facingAt(event.currentTarget, event, cameraSide), false);
		}
	}

	function onPointerUp(event: PointerEvent<HTMLDivElement>) {
		if (held.current) {
			held.current = false;
			onTurn(facingAt(event.currentTarget, event, cameraSide), true);
		}
	}

	function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
		const steps: Record<string, number> = {
			ArrowDown: -TURN_STEP,
			ArrowLeft: -TURN_STEP,
			ArrowRight: TURN_STEP,
			ArrowUp: TURN_STEP,
		};
		const step = steps[event.key];
		if (step !== undefined) {
			event.preventDefault();
			onTurn(normalizeFacing(facing + step), true);
		} else if (event.key === "Home") {
			event.preventDefault();
			onTurn(cameraSide, true);
		}
	}

	return (
		<div
			aria-disabled={disabled}
			aria-label="Turn the merc"
			aria-valuemax={180}
			aria-valuemin={-179}
			aria-valuenow={facingDegrees(facing - cameraSide)}
			aria-valuetext={`${facingDegrees(facing - cameraSide)} degrees from the camera`}
			className="relative size-14 shrink-0 cursor-grab touch-none rounded-full bg-card outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring active:cursor-grabbing aria-disabled:pointer-events-none aria-disabled:opacity-50"
			onKeyDown={onKeyDown}
			onPointerCancel={() => {
				held.current = false;
			}}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			role="slider"
			tabIndex={disabled ? -1 : 0}
		>
			<svg aria-hidden className="size-full" viewBox="0 0 56 56">
				<title>Turn</title>
				{/* The camera's seat on the ring. */}
				<path
					className="fill-muted-foreground"
					d="M24 49.5h8a1.5 1.5 0 0 1 1.5 1.5v3h-11v-3a1.5 1.5 0 0 1 1.5-1.5Z"
				/>
				<g
					style={{
						transform: `rotate(${swing}deg)`,
						transformOrigin: "28px 28px",
					}}
				>
					{/* Shoulders, head, and the way he faces (down at rest). */}
					<rect
						className="fill-foreground/25"
						height="11"
						rx="5.5"
						width="26"
						x="15"
						y="22.5"
					/>
					<circle className="fill-foreground/70" cx="28" cy="28" r="6.5" />
					<path className="fill-primary" d="M28 46 21.5 36.5h13Z" />
				</g>
			</svg>
		</div>
	);
}
