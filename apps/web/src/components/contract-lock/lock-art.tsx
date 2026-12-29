import { cn } from "@hype/ui/lib/utils";

/**
 * The padlock of everything locked on the site: steel and brass like the ones
 * in TF2, drawn in its own colours so it reads the same on every card, in
 * light and in dark. `data-shackle` is the part that swings open
 * (./lock-opening.tsx).
 */
export function Padlock({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("shrink-0 overflow-visible", className)}
			fill="none"
			viewBox="0 0 24 24"
		>
			<g
				data-shackle=""
				style={{ transformBox: "fill-box", transformOrigin: "100% 100%" }}
			>
				<path
					d="M7.5 12.5V7.6a4.5 4.5 0 0 1 9 0v4.9"
					stroke="oklch(0.6 0.02 250)"
					strokeWidth="2.8"
				/>
				<path
					d="M7.1 11V7.6a4.9 4.9 0 0 1 3.4-4.65"
					stroke="oklch(0.86 0.012 250)"
					strokeWidth="0.8"
				/>
			</g>
			<rect
				fill="oklch(0.78 0.135 82)"
				height="12"
				rx="2.4"
				width="16.4"
				x="3.8"
				y="10.4"
			/>
			<path
				d="M3.8 16.6h16.4V20a2.4 2.4 0 0 1-2.4 2.4H6.2A2.4 2.4 0 0 1 3.8 20z"
				fill="oklch(0.69 0.135 70)"
			/>
			<path
				d="M6.2 10.4h11.6a2.4 2.4 0 0 1 2.3 1.7H3.9a2.4 2.4 0 0 1 2.3-1.7z"
				fill="oklch(0.88 0.11 90)"
			/>
			<path
				d="M12 13.3a1.8 1.8 0 0 1 1 3.3l.5 2.6h-3l.5-2.6a1.8 1.8 0 0 1 1-3.3z"
				fill="oklch(0.27 0.045 65)"
			/>
		</svg>
	);
}

/**
 * The badge that marks a locked contract from afar: the padlock on a dark
 * plate. It says nothing to a screen reader, the words next to it do.
 */
export function LockBadge({ className }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[oklch(0.25_0.02_250)] shadow-sm",
				className
			)}
		>
			<Padlock className="size-7" />
		</span>
	);
}
