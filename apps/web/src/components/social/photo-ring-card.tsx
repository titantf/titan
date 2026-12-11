"use client";

// One card of the photo ring (photo-ring.tsx) and its press.
import { useEffect, useRef, useState } from "react";

import { CORNER, clamp, SINK } from "./photo-ring-math";

/* ── one card, and its press ───────────────────────────────────────────
   A spring on the pointer position (-1..1 each axis); the tilt and both
   gradients are readings of that one number. The card sinks under the
   pointer rather than lifting. */
function useSpring(target: number, instant: boolean) {
	const [at, setAt] = useState(target);
	const cur = useRef(target);
	const vel = useRef(0);
	useEffect(() => {
		if (instant) {
			cur.current = target;
			vel.current = 0;
			setAt(target);
			return;
		}
		const k = 0.16;
		const decay = 0.72;
		let prev = 0;
		let id = 0;
		const tick = (t: number) => {
			const dt = prev ? clamp((t - prev) / 16.67, 0, 2.5) : 1;
			prev = t;
			vel.current += (target - cur.current) * k * dt;
			vel.current *= decay ** dt;
			cur.current += vel.current * dt;
			if (
				Math.abs(target - cur.current) < 0.002 &&
				Math.abs(vel.current) < 0.002
			) {
				cur.current = target;
				vel.current = 0;
				setAt(target);
				return;
			}
			setAt(cur.current);
			id = requestAnimationFrame(tick);
		};
		id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	}, [target, instant]);
	return at;
}

export function RingCard({
	src,
	alt,
	color,
	width,
	height,
	off,
}: {
	src: string;
	alt: string;
	color?: string;
	width: number;
	height: number;
	off: boolean;
}) {
	const skin = useRef<HTMLDivElement | null>(null);
	const [pt, setPt] = useState({ x: 0, y: 0 });
	const [on, setOn] = useState(false);
	const live = on && !off;
	const sx = useSpring(live ? pt.x : 0, off);
	const sy = useSpring(live ? pt.y : 0, off);
	const lit = useSpring(live ? 1 : 0, off);

	const deep = SINK / 100;
	const max = deep * 13;
	const px = ((sx + 1) / 2) * 100;
	const py = ((sy + 1) / 2) * 100;
	const dark = deep * 0.5 * lit;
	const rim = deep * 0.16 * lit;

	return (
		<div
			className="pp-card"
			onPointerCancel={() => setOn(false)}
			onPointerMove={(e) => {
				if (e.pointerType !== "mouse") {
					return;
				}
				const el = skin.current;
				if (!el) {
					return;
				}
				const b = el.getBoundingClientRect();
				setPt({
					x: clamp(((e.clientX - b.left) / b.width) * 2 - 1, -1, 1),
					y: clamp(((e.clientY - b.top) / b.height) * 2 - 1, -1, 1),
				});
				setOn(true);
			}}
			onPointerOut={(e) => {
				const el = skin.current;
				const to = e.relatedTarget as Node | null;
				if (!(el && to && el.contains(to))) {
					setOn(false);
				}
			}}
			ref={skin}
			style={{
				backgroundColor: color,
				borderRadius: CORNER,
				transform: `translateZ(${(-10 * deep * lit).toFixed(2)}px) rotateX(${(-sy * max).toFixed(2)}deg) rotateY(${(sx * max).toFixed(2)}deg)`,
			}}
		>
			{/* biome-ignore lint/performance/noImgElement: stored pictures on media.titan.tf; no next/image loader */}
			<img
				alt={alt}
				decoding="async"
				draggable={false}
				height={height}
				loading="lazy"
				src={src}
				width={width}
			/>
			<span
				aria-hidden="true"
				className="pp-sheen"
				style={{
					backgroundImage: `radial-gradient(44% 36% at ${px.toFixed(1)}% ${py.toFixed(1)}%, rgba(9, 14, 28, ${dark.toFixed(3)}) 0%, rgba(9, 14, 28, 0) 100%), radial-gradient(54% 44% at ${(100 - px).toFixed(1)}% ${(100 - py).toFixed(1)}%, rgba(255, 255, 255, ${rim.toFixed(3)}) 0%, rgba(255, 255, 255, 0) 100%)`,
					borderRadius: CORNER,
				}}
			/>
		</div>
	);
}
