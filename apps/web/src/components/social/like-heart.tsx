"use client";

import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

/** Matches --like-burst-dur in like-heart.css. */
const BURST_MS = 600;
const DOTS = 8;
const DIST = 20;

interface Dot {
	delay: string;
	dur: string;
	end: string;
	size: string;
	x: string;
	y: string;
}

/**
 * Each like throws the 8 dots on a slightly different path, speed, delay,
 * end size and dot size, so no two bursts look the same.
 */
function seedDots(): Dot[] {
	return Array.from({ length: DOTS }, (_, i) => {
		const angle = (360 / DOTS) * i + (Math.random() * 2 - 1) * 16;
		const mag = DIST * (0.68 + Math.random() * 0.5);
		const rad = (angle * Math.PI) / 180;
		return {
			delay: `${(Math.random() * 70).toFixed(0)}ms`,
			dur: `calc(var(--like-burst-dur) * ${(0.78 + Math.random() * 0.44).toFixed(3)})`,
			end: (0.35 + Math.random() * 0.4).toFixed(2),
			size: (0.6 + Math.random() * 0.8).toFixed(2),
			x: `${(Math.cos(rad) * mag).toFixed(2)}px`,
			y: `${(Math.sin(rad) * mag).toFixed(2)}px`,
		};
	});
}

/**
 * The like heart: an outline that fills with the like colour, dips and springs
 * back, and throws a ring of dots, only when the player likes it (not when a
 * liked post loads). Unliking just empties it. Styles: `.like-heart` in
 * like-heart.css. Reduced motion keeps the fill and the dip but drops the dots.
 */
export function LikeHeart({
	liked,
	className,
}: {
	liked: boolean;
	className?: string;
}) {
	const [burst, setBurst] = useState<{ dots: Dot[]; id: number } | null>(null);
	const previous = useRef(liked);
	const timer = useRef<number | undefined>(undefined);

	useEffect(() => {
		const was = previous.current;
		previous.current = liked;
		if (liked === was) {
			return;
		}
		window.clearTimeout(timer.current);
		if (!liked) {
			setBurst(null);
			return;
		}
		setBurst((b) => ({ dots: seedDots(), id: (b?.id ?? 0) + 1 }));
		timer.current = window.setTimeout(
			() => setBurst(null),
			BURST_MS * 1.25 + 120
		);
	}, [liked]);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	return (
		<span
			aria-hidden="true"
			className={cn("like-heart", className)}
			data-bursting={burst ? "" : undefined}
			data-liked={liked ? "" : undefined}
		>
			<span className="like-heart-icon">
				{/* `size-full` keeps the buttons' own svg sizes off it. */}
				<svg
					aria-hidden="true"
					className="size-full"
					fill="none"
					viewBox="0 0 16 16"
					xmlns="http://www.w3.org/2000/svg"
				>
					<path
						clipRule="evenodd"
						d="M7.99511 3.42388C6.66221 1.8656 4.4395 1.44643 2.76947 2.87334C1.09944 4.30026 0.86432 6.68598 2.17581 8.3736C3.26622 9.77674 6.56619 12.7361 7.64774 13.6939C7.76874 13.801 7.82925 13.8546 7.89982 13.8757C7.96141 13.8941 8.02881 13.8941 8.0904 13.8757C8.16097 13.8546 8.22147 13.801 8.34248 13.6939C9.42403 12.7361 12.724 9.77674 13.8144 8.3736C15.1259 6.68598 14.9195 4.28525 13.2207 2.87334C11.522 1.46144 9.32801 1.8656 7.99511 3.42388Z"
						fillRule="evenodd"
						stroke="currentColor"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="1.5"
					/>
				</svg>
			</span>
			{burst ? (
				<span className="like-heart-dots" key={burst.id}>
					{burst.dots.map((d, i) => (
						<i
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed ring of 8 dots
							key={i}
							style={
								{
									"--like-x": d.x,
									"--like-y": d.y,
									"--like-dur": d.dur,
									"--like-delay": d.delay,
									"--like-end": d.end,
									"--like-size": d.size,
								} as CSSProperties
							}
						/>
					))}
				</span>
			) : null}
		</span>
	);
}
