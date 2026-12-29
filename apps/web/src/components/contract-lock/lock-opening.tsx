"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef } from "react";

import { prefersReducedMotion } from "@/lib/a11y";

import { Padlock } from "./lock-art";

/** The whole play, in ms: the lock shows, springs open, and gives way. */
const LENGTH = 1300;

/**
 * The last requirement is met: the padlock springs open over what it kept
 * shut, then fades away. It waits until it is on the screen, lies over a
 * `relative` box and takes no clicks. With reduced motion it is over at once.
 */
export function LockOpening({
	className,
	onDone,
}: {
	className?: string;
	onDone: () => void;
}) {
	const plate = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const box = plate.current;
		const shackle = box?.querySelector("[data-shackle]");
		if (!(box && shackle) || prefersReducedMotion()) {
			onDone();
			return;
		}
		const swing = shackle.animate(
			[
				{ transform: "none" },
				{ offset: 0.45, transform: "translateY(-14%)" },
				{ transform: "translateY(-14%) rotate(24deg)" },
			],
			{
				delay: 300,
				duration: 380,
				easing: "cubic-bezier(0.3, 1.5, 0.6, 1)",
				fill: "both",
			}
		);
		const fade = box.animate(
			[{ opacity: 1 }, { offset: 0.72, opacity: 1 }, { opacity: 0 }],
			{ duration: LENGTH }
		);
		fade.onfinish = onDone;
		swing.pause();
		fade.pause();
		const seen = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					seen.disconnect();
					swing.play();
					fade.play();
				}
			},
			{ threshold: 0.5 }
		);
		seen.observe(box);
		return () => {
			seen.disconnect();
			swing.cancel();
			fade.cancel();
		};
	}, [onDone]);
	return (
		<div
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-[color-mix(in_oklab,var(--kind)_18%,var(--card))] opacity-0",
				className
			)}
			ref={plate}
		>
			<Padlock className="size-12" />
		</div>
	);
}
