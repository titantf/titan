import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import "@/birthday-cake.css";

/**
 * The birthday cake: two chunky tiers, dripping icing, sprinkles and one
 * candle whose flame flickers (still under reduced motion). Our own art, drawn
 * in the same thick-outline style as the item art. Worn next to a name on the
 * day, and big on the birthday banner. Styles: `.bday-cake` in birthday-cake.css.
 */
export function BirthdayCake({
	size = 20,
	className,
	label,
}: {
	size?: number;
	className?: string;
	/** Read out by screen readers; decorative when left out. */
	label?: string;
}) {
	return (
		<svg
			aria-hidden={label ? undefined : true}
			aria-label={label}
			className={cn("bday-cake", className)}
			fill="none"
			role={label ? "img" : undefined}
			style={{ "--s": `${size}px` } as CSSProperties}
			viewBox="0 0 64 64"
		>
			{/* plate */}
			<ellipse cx="32" cy="57" fill="var(--bday-plate)" rx="27" ry="4.5" />
			{/* bottom tier */}
			<path
				d="M9 38h46v15a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4Z"
				fill="var(--bday-sponge)"
				stroke="var(--bday-ink)"
				strokeLinejoin="round"
				strokeWidth="2.5"
			/>
			<path
				d="M9 38h46v5c-3 0-3 4-6.5 4S45 42 41.5 42s-3 5-6.5 5-3.5-5-7-5-3.5 4-7 4-3.5-4-7-4-3 3-5 3Z"
				fill="var(--bday-icing)"
				stroke="var(--bday-ink)"
				strokeLinejoin="round"
				strokeWidth="2.5"
			/>
			{/* top tier */}
			<path
				d="M17 24h30v14H17Z"
				fill="var(--bday-sponge)"
				stroke="var(--bday-ink)"
				strokeLinejoin="round"
				strokeWidth="2.5"
			/>
			<path
				d="M17 24h30v4c-2.5 0-2.5 3.5-5.5 3.5S38.5 28 35.5 28s-2.5 4-5.5 4-3-4-6-4-2.5 3-5 3l-2-1Z"
				fill="var(--bday-icing)"
				stroke="var(--bday-ink)"
				strokeLinejoin="round"
				strokeWidth="2.5"
			/>
			{/* sprinkles */}
			<g strokeLinecap="round" strokeWidth="2.4">
				<path d="M15 50l2-1.5" stroke="oklch(0.831 0.139 72)" />
				<path d="M24 52l2.4.4" stroke="oklch(0.878 0.138 202.9)" />
				<path d="M33 50.5l1.6-1.8" stroke="oklch(0.896 0.184 152.9)" />
				<path d="M42 52.5l2.2-.8" stroke="oklch(0.674 0.289 320.6)" />
				<path d="M49 49.5l1.2 2" stroke="oklch(0.831 0.139 72)" />
				<path d="M23 35l1.8-1" stroke="oklch(0.649 0.189 276)" />
				<path d="M32 36l2 .6" stroke="oklch(0.831 0.139 72)" />
				<path d="M40 34.5l1.4 1.6" stroke="oklch(0.878 0.138 202.9)" />
			</g>
			{/* candle */}
			<rect
				fill="var(--bday-candle)"
				height="12"
				rx="1.5"
				stroke="var(--bday-ink)"
				strokeWidth="2.5"
				width="6"
				x="29"
				y="12"
			/>
			<path
				d="M29.5 16.5l5-2.5M29.5 21l5-2.5"
				stroke="var(--bday-ink)"
				strokeWidth="1.6"
			/>
			<path
				d="M32 12V9.5"
				stroke="var(--bday-ink)"
				strokeLinecap="round"
				strokeWidth="2"
			/>
			{/* flame */}
			<g className="bday-cake-flame">
				<path
					d="M32 1.5c3.2 3.4 4.4 5.6 4.4 7.4A4.4 4.4 0 0 1 32 13.3a4.4 4.4 0 0 1-4.4-4.4c0-1.8 1.2-4 4.4-7.4Z"
					fill="oklch(0.831 0.139 72)"
					stroke="var(--bday-ink)"
					strokeLinejoin="round"
					strokeWidth="2"
				/>
				<path
					d="M32 6.5c1.3 1.5 1.9 2.5 1.9 3.3a1.9 1.9 0 0 1-3.8 0c0-.8.6-1.8 1.9-3.3Z"
					fill="oklch(0.97 0.06 95)"
				/>
			</g>
		</svg>
	);
}
