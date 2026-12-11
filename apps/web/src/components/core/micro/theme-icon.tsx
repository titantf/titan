"use client";

import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { useId } from "react";

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * Sun in light mode, moon in dark, one drawing that morphs between them:
 * the rays fold in and turn away, the sun swells, and a second circle slides
 * in to bite the crescent out of it. It follows the `.dark` class itself, so
 * it is right on the first paint and whichever control changes the theme.
 * `morph` turns on the animation (after a tap); before that it just shows
 * the right one. It uses keyframes, not transitions, because the theme
 * switch turns transitions off for a frame. Styles: `.theme-icon` in index.css.
 */
export function ThemeIcon({
	className,
	morph = false,
}: {
	className?: string;
	morph?: boolean;
}) {
	const id = useId();
	const ring = `${id}-ring`;
	const inside = `${id}-inside`;
	return (
		<svg
			aria-hidden="true"
			className={cn("theme-icon", className)}
			data-morph={morph ? "" : undefined}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<defs>
				{/* The sun's ring, less the bite. */}
				<mask
					height="36"
					id={ring}
					maskUnits="userSpaceOnUse"
					width="36"
					x="-6"
					y="-6"
				>
					<rect fill="white" height="36" width="36" x="-6" y="-6" />
					<circle
						className="theme-icon-bite"
						cx="17.5"
						cy="6.5"
						fill="black"
						r="7"
						stroke="none"
					/>
				</mask>
				{/* The bite's edge, only where it falls inside the sun. */}
				<mask
					height="36"
					id={inside}
					maskUnits="userSpaceOnUse"
					width="36"
					x="-6"
					y="-6"
				>
					<circle
						className="theme-icon-core"
						cx="12"
						cy="12"
						fill="white"
						r="9"
						stroke="none"
					/>
				</mask>
			</defs>
			<g className="theme-icon-rays">
				{RAYS.map((deg) => (
					<line
						key={deg}
						style={{ "--ray": `${deg}deg` } as CSSProperties}
						x1="12"
						x2="12"
						y1="1.75"
						y2="3.75"
					/>
				))}
			</g>
			{/* Masks sit on still groups: a mask on a moving shape moves with it. */}
			<g mask={`url(#${ring})`}>
				<circle className="theme-icon-core" cx="12" cy="12" r="9" />
			</g>
			<g mask={`url(#${inside})`}>
				<circle className="theme-icon-bite" cx="17.5" cy="6.5" r="7" />
			</g>
		</svg>
	);
}
