"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { haptic } from "@/lib/haptics";

/** Two taps this close in time (ms) and place (px) are a double tap. */
const DOUBLE_MS = 320;
const DOUBLE_SLOP = 32;
/** A touch that moves further than this (px) is a scroll, not a tap. */
const TAP_SLOP = 10;
/** How long the heart stays (ms); matches .tap-heart in feed-touch.css. */
const HEART_MS = 900;
const INTERACTIVE =
	"a,button,input,textarea,select,label,summary,video,[role=button],[contenteditable=true]";

interface Heart {
	id: number;
	x: number;
	y: number;
}

/**
 * Double tap a post's text or photos to like it, with a heart where the
 * finger was (Instagram, Threads). Touch only; links and buttons inside keep
 * their own taps, and a double tap never unlikes.
 */
export function DoubleTapLike({
	children,
	className,
	onLike,
}: {
	children: ReactNode;
	className?: string;
	onLike: () => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	const like = useRef(onLike);
	like.current = onLike;
	const [hearts, setHearts] = useState<Heart[]>([]);

	useEffect(() => {
		const el = box.current;
		if (!el) {
			return;
		}
		let start: { x: number; y: number } | null = null;
		let last: { t: number; x: number; y: number } | null = null;
		let seq = 0;
		const timers = new Set<number>();
		const onStart = (e: TouchEvent) => {
			const [t] = e.touches;
			start =
				e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
		};
		const onEnd = (e: TouchEvent) => {
			const [t] = e.changedTouches;
			const from = start;
			start = null;
			const tapped =
				t &&
				from &&
				Math.hypot(t.clientX - from.x, t.clientY - from.y) <= TAP_SLOP &&
				!(e.target as Element | null)?.closest(INTERACTIVE);
			if (!(tapped && t)) {
				last = null;
				return;
			}
			const prev = last;
			if (
				!prev ||
				e.timeStamp - prev.t > DOUBLE_MS ||
				Math.hypot(t.clientX - prev.x, t.clientY - prev.y) > DOUBLE_SLOP
			) {
				last = { t: e.timeStamp, x: t.clientX, y: t.clientY };
				return;
			}
			last = null;
			// No zoom, no word selected, no click: the double tap is the like.
			e.preventDefault();
			const rect = el.getBoundingClientRect();
			seq += 1;
			const heart = {
				id: seq,
				x: t.clientX - rect.left,
				y: t.clientY - rect.top,
			};
			setHearts((list) => [...list, heart]);
			const timer = window.setTimeout(() => {
				timers.delete(timer);
				setHearts((list) => list.filter((h) => h.id !== heart.id));
			}, HEART_MS);
			timers.add(timer);
			haptic();
			like.current();
		};
		el.addEventListener("touchstart", onStart, { passive: true });
		el.addEventListener("touchend", onEnd);
		return () => {
			el.removeEventListener("touchstart", onStart);
			el.removeEventListener("touchend", onEnd);
			for (const timer of timers) {
				window.clearTimeout(timer);
			}
		};
	}, []);

	return (
		<div className={cn("double-tap relative", className)} ref={box}>
			{children}
			{hearts.map((h) => (
				<span
					aria-hidden="true"
					className="tap-heart"
					key={h.id}
					style={{ left: h.x, top: h.y }}
				>
					<svg
						aria-hidden="true"
						fill="currentColor"
						viewBox="0 0 16 16"
						xmlns="http://www.w3.org/2000/svg"
					>
						<path d="M7.99511 3.42388C6.66221 1.8656 4.4395 1.44643 2.76947 2.87334C1.09944 4.30026 0.86432 6.68598 2.17581 8.3736C3.26622 9.77674 6.56619 12.7361 7.64774 13.6939C7.76874 13.801 7.82925 13.8546 7.89982 13.8757C7.96141 13.8941 8.02881 13.8941 8.0904 13.8757C8.16097 13.8546 8.22147 13.801 8.34248 13.6939C9.42403 12.7361 12.724 9.77674 13.8144 8.3736C15.1259 6.68598 14.9195 4.28525 13.2207 2.87334C11.522 1.46144 9.32801 1.8656 7.99511 3.42388Z" />
					</svg>
				</span>
			))}
		</div>
	);
}
