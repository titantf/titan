"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

const TURN_MS = 700;
/** At least one full turn, so a refresh that answers at once still reads. */
const MIN_MS = TURN_MS;

function reducedMotion() {
	return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Wraps a refresh icon. While `spinning`, it winds up and turns; when the
 * work ends it does not snap back: it finishes the turn it is on and settles
 * with a small overshoot. Reduced motion: it stays still.
 */
export function SpinSettle({
	spinning,
	children,
	className,
}: {
	spinning: boolean;
	children: ReactNode;
	className?: string;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const loop = useRef<Animation | null>(null);
	const started = useRef(0);
	const settleTimer = useRef<number | undefined>(undefined);

	useEffect(() => {
		const el = ref.current;
		if (!el || reducedMotion()) {
			return;
		}
		if (spinning) {
			window.clearTimeout(settleTimer.current);
			if (loop.current) {
				return;
			}
			for (const a of el.getAnimations()) {
				a.cancel();
			}
			started.current = performance.now();
			// A quick wind-up back, then a steady turn.
			el.animate([{ rotate: "0deg" }, { rotate: "-25deg" }], {
				duration: 120,
				easing: "ease-out",
			});
			loop.current = el.animate([{ rotate: "-25deg" }, { rotate: "335deg" }], {
				delay: 120,
				duration: TURN_MS,
				easing: "linear",
				iterations: Number.POSITIVE_INFINITY,
			});
			return;
		}
		const running = loop.current;
		if (!running) {
			return;
		}
		const settle = () => {
			const t = Math.max(0, Number(running.currentTime ?? 0) - 120);
			const angle = -25 + ((t % TURN_MS) / TURN_MS) * 360;
			running.cancel();
			loop.current = null;
			el.animate([{ rotate: `${angle}deg` }, { rotate: "360deg" }], {
				duration: 280 + ((360 - angle) / 360) * 300,
				easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
			});
		};
		const left = MIN_MS - (performance.now() - started.current);
		if (left > 0) {
			settleTimer.current = window.setTimeout(settle, left);
		} else {
			settle();
		}
	}, [spinning]);

	useEffect(
		() => () => {
			window.clearTimeout(settleTimer.current);
			loop.current?.cancel();
		},
		[]
	);

	return (
		<span
			aria-hidden="true"
			className={cn("inline-flex shrink-0", className)}
			ref={ref}
		>
			{children}
		</span>
	);
}
