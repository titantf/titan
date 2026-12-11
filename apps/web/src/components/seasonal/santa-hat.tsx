"use client";

import { cn } from "@hype/ui/lib/utils";

import { useSeasonDecor } from "@/hooks/use-seasonal-theme";

/**
 * A Santa hat worn by a round avatar. Put it inside the Avatar root (it is
 * `relative`).
 *
 * The drawing is in the avatar's own space: the viewBox is the avatar box and
 * the avatar circle is centre (50, 50), radius 50. The fur brim is an arc of
 * that same circle (radius 45), so it hugs the head at every avatar size, and
 * the cap rises from it. The whole hat is turned 20 degrees to the left about
 * the avatar's centre, which keeps the brim on the circle. It overflows the
 * box upward and never shifts layout. Christmas only, never in the quiet look.
 */
export function SantaHat({ className }: { className?: string }) {
	const season = useSeasonDecor();
	if (season !== "christmas") {
		return null;
	}
	return (
		<svg
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute inset-0 z-10 size-full overflow-visible drop-shadow-[0_1px_1px_rgb(0_0_0/0.3)]",
				className
			)}
			data-season-decor=""
			fill="none"
			viewBox="0 0 100 100"
			xmlns="http://www.w3.org/2000/svg"
		>
			<g transform="rotate(-20 50 50)">
				<g transform="translate(50 14) scale(0.92 1)">
					{/* The cap. Its base is the brim's own arc, so nothing shows below the fur. */}
					<path
						d="M29 1.6C29-17 22-34 4-41C-12-47-34-42.5-44-30.6C-47-27-46-23-42-23C-34-30.6-24-32-22-25.5C-27-19-29-8.5-29 1.6A45 45 0 0 1 29 1.6Z"
						fill="var(--season-hat)"
					/>
					<circle cx="-45.5" cy="-25.5" fill="var(--season-hat-trim)" r="7.5" />
				</g>
				{/* The fur brim: 38 degrees to each side of the top, on the avatar's circle. */}
				<path
					d="M22.3 14.5A45 45 0 0 1 77.7 14.5"
					stroke="var(--season-hat-trim)"
					strokeLinecap="round"
					strokeWidth="12"
				/>
			</g>
		</svg>
	);
}
