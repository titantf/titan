// Avatar hats: original drawings in inline SVG (flair.css). A module of its
// own so the drawings load only where a hat is worn (player-avatar.tsx loads
// it lazily). No hooks, so it renders on the server as well.
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { ART } from "./art";
import { flairSlug, isAnimated } from "./flair-model";
import { BIRTHDAY_HAT_SHAPES } from "./hats-birthday";
import { RACK_HAT_SHAPES } from "./hats-rack";

const HAT_SHAPES: Record<string, ReactNode> = {
	beanie: (
		<>
			<path d="M6 28C6 12 34 12 34 28Z" fill="var(--hat-a)" />
			<path
				d="M11 19h18M9 23h22"
				fill="none"
				stroke="var(--hat-c)"
				strokeWidth="1.4"
			/>
			<rect fill="var(--hat-c)" height="6" rx="2" width="32" x="4" y="24" />
			<circle cx="20" cy="9" fill="var(--hat-b)" r="4.5" />
		</>
	),
	cap: (
		<>
			<path d="M8 27C8 12 32 12 32 27Z" fill="var(--hat-a)" />
			<path d="M20 13v14" stroke="var(--hat-b)" strokeWidth="1" />
			<path d="M26 25Q38 23 39.5 27.5L24 29Z" fill="var(--hat-b)" />
			<circle cx="20" cy="13" fill="var(--hat-c)" r="1.6" />
		</>
	),
	crown: (
		<>
			<path
				d="M6 28L7.5 10L14 18L20 5L26 18L32.5 10L34 28Z"
				fill="var(--hat-a)"
			/>
			<rect fill="var(--hat-b)" height="4" rx="1" width="28" x="6" y="24" />
			<circle cx="7.5" cy="10" fill="var(--hat-c)" r="2" />
			<circle cx="20" cy="5" fill="var(--hat-c)" r="2.2" />
			<circle cx="32.5" cy="10" fill="var(--hat-c)" r="2" />
		</>
	),
	halo: (
		<>
			<ellipse
				cx="20"
				cy="20"
				fill="none"
				opacity="0.35"
				rx="14"
				ry="4.5"
				stroke="var(--hat-b)"
				strokeWidth="6"
			/>
			<ellipse
				cx="20"
				cy="20"
				fill="none"
				rx="14"
				ry="4.5"
				stroke="var(--hat-a)"
				strokeWidth="2.6"
			/>
		</>
	),
	party: (
		<>
			<path d="M11 29L29 29L20 3Z" fill="var(--hat-a)" />
			<path
				d="M14.5 20L24.5 16M12.8 25L27 20"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="2"
			/>
			<circle cx="20" cy="3.5" fill="var(--hat-c)" r="3" />
		</>
	),
	/*
	 * Santa Hat 2026, the Christmas 2026 season item. It is the December Santa
	 * hat (seasonal/santa-hat.tsx), the same drawing, so a player who keeps the
	 * item wears the hat they know all year. Drawn in the avatar's own space
	 * (HAT_VIEW_BOX): the avatar circle is centre (50, 50), radius 50, the fur
	 * brim is an arc of that circle, and the hat is turned 20 degrees to the
	 * left about the centre, so it hugs the head at every avatar size.
	 */
	"santa-2026": (
		<g transform="rotate(-20 50 50)">
			<g transform="translate(50 14) scale(0.92 1)">
				<path
					d="M29 1.6C29-17 22-34 4-41C-12-47-34-42.5-44-30.6C-47-27-46-23-42-23C-34-30.6-24-32-22-25.5C-27-19-29-8.5-29 1.6A45 45 0 0 1 29 1.6Z"
					fill="var(--hat-a)"
				/>
				<circle cx="-45.5" cy="-25.5" fill="var(--hat-b)" r="7.5" />
			</g>
			<path
				d="M22.3 14.5A45 45 0 0 1 77.7 14.5"
				fill="none"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="12"
			/>
		</g>
	),
	sprout: (
		<>
			<path
				d="M20 30C20 25 20 21 20 16"
				fill="none"
				stroke="var(--hat-c)"
				strokeLinecap="round"
				strokeWidth="1.8"
			/>
			<path d="M20 19C12 19 9 13 10 8C16 8 20 12 20 19Z" fill="var(--hat-a)" />
			<path d="M20 16C26 15 31 10 30 5C24 5 20 9 20 16Z" fill="var(--hat-b)" />
		</>
	),
};

/** Hats drawn in the avatar's own box instead of the small hat box. */
const HAT_VIEW_BOX: Record<string, string> = {
	"santa-2026": "0 0 100 100",
};

/** An avatar hat, drawn over the top of the avatar. */
export function HatArt({ id }: { id: string }) {
	const slug = flairSlug(id);
	const shape =
		HAT_SHAPES[slug] ?? RACK_HAT_SHAPES[slug] ?? BIRTHDAY_HAT_SHAPES[slug];
	if (!shape) {
		return null;
	}
	return (
		<svg
			{...ART}
			aria-hidden="true"
			className={cn(
				"flair-hat",
				`flair-hat--${slug}`,
				isAnimated(id) && "flair-anim"
			)}
			focusable="false"
			viewBox={HAT_VIEW_BOX[slug] ?? "0 0 40 30"}
		>
			{shape}
		</svg>
	);
}
