"use client";

import { cn } from "@hype/ui/lib/utils";
import { useRef } from "react";

import {
	StaffLevelBadge,
	type StaffLevelBadgeTarget,
} from "@/components/progression/staff-level-badge";
import { prefersReducedMotion } from "@/lib/a11y";

/*
 * A team, contributor or donor level badge as a solid piece of metal (#1430).
 * These have drawn art and no model, so the thickness is the same drawing
 * stacked back to front, darker behind, turned in CSS 3D: nothing to load,
 * and it is there from the first frame.
 */

/** The drawings behind the front one, back to front. */
const LAYERS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
/** How thick it is, in share of its size. */
const DEPTH = 0.09;
/** Degrees a drag turns per CSS px. */
const DRAG_TURN = 0.7;
/** Degrees it leans toward a mouse, at the edge. */
const LEAN = 14;
/** The furthest a drag tips it, so it never stands on its head. */
const MAX_TIP = 60;
/** The angle it rests at, so its thickness shows. */
const REST = { x: -6, y: -22 } as const;

const turnOf = (x: number, y: number) => `rotateX(${x}deg) rotateY(${y}deg)`;

/** A level badge in 3D that a drag turns all the way round. */
export function StaffBadge3D({
	size,
	target,
}: {
	size: number;
	target: StaffLevelBadgeTarget;
}) {
	const body = useRef<HTMLSpanElement>(null);
	const angle = useRef<{ x: number; y: number }>({ ...REST });
	const held = useRef<{ id: number; x: number; y: number } | null>(null);
	const turn = (x: number, y: number) => {
		if (body.current) {
			body.current.style.transform = turnOf(x, y);
		}
	};
	const step = (size * DEPTH) / LAYERS.length;
	const depthOf = (i: number) => (i - LAYERS.length / 2) * step;
	return (
		<span
			className="relative inline-block shrink-0 cursor-grab touch-none select-none active:cursor-grabbing"
			data-badge-3d="layers"
			onPointerCancel={() => {
				held.current = null;
			}}
			onPointerDown={(e) => {
				held.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
				e.currentTarget.setPointerCapture(e.pointerId);
			}}
			onPointerLeave={() => {
				if (!held.current) {
					turn(angle.current.x, angle.current.y);
				}
			}}
			onPointerMove={(e) => {
				const from = held.current;
				const now = angle.current;
				if (from && from.id === e.pointerId) {
					const tip = now.x - (e.clientY - from.y) * DRAG_TURN;
					now.x = Math.min(MAX_TIP, Math.max(-MAX_TIP, tip));
					now.y += (e.clientX - from.x) * DRAG_TURN;
					from.x = e.clientX;
					from.y = e.clientY;
					turn(now.x, now.y);
					return;
				}
				// Touch has no hover: only a mouse or pen leans it.
				if (e.pointerType === "touch" || prefersReducedMotion()) {
					return;
				}
				const r = e.currentTarget.getBoundingClientRect();
				const dx = ((e.clientX - r.left) / r.width) * 2 - 1;
				const dy = ((e.clientY - r.top) / r.height) * 2 - 1;
				turn(now.x - dy * LEAN, now.y + dx * LEAN);
			}}
			onPointerUp={() => {
				held.current = null;
			}}
			style={{ height: size, perspective: size * 5, width: size }}
		>
			<span
				className="absolute inset-0 block transition-transform duration-150 ease-out motion-reduce:transition-none"
				ref={body}
				style={{
					transform: turnOf(REST.x, REST.y),
					transformStyle: "preserve-3d",
				}}
			>
				{LAYERS.map((i) => (
					<span
						aria-hidden="true"
						className={cn(
							"absolute inset-0 block",
							// The back is the drawing itself, the rim between is dark.
							i === 0 ? "brightness-75" : "brightness-50"
						)}
						key={i}
						style={{ transform: `translateZ(${depthOf(i)}px)` }}
					>
						<StaffLevelBadge
							{...target}
							className="drop-shadow-none"
							decorative
							showNumber={false}
							size={size}
						/>
					</span>
				))}
				<span
					className="absolute inset-0 block"
					style={{ transform: `translateZ(${depthOf(LAYERS.length)}px)` }}
				>
					<StaffLevelBadge
						{...target}
						className="drop-shadow-none"
						decorative
						size={size}
					/>
				</span>
			</span>
		</span>
	);
}
