import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

/**
 * A progress bar filled with liquid: it pours in from empty when it first
 * shows, the leading edge is a moving wave, and it sloshes and settles as it
 * stops. A full gauge turns the success colour and goes still. Styles:
 * `.slosh` in micro.css. Reduced motion: a still fill.
 */
export function SloshGauge({
	value,
	label,
	className,
}: {
	/** 0 to 100. */
	value: number;
	label: string;
	className?: string;
}) {
	const pct = Math.max(0, Math.min(100, value));
	const full = pct >= 100;
	return (
		<div
			aria-label={label}
			aria-valuemax={100}
			aria-valuemin={0}
			aria-valuenow={Math.round(pct)}
			className={cn("slosh", className)}
			data-full={full ? "" : undefined}
			role="progressbar"
			style={{ "--slosh": `${pct}%` } as CSSProperties}
		>
			<div className="slosh-fill">
				{full || pct === 0 ? null : (
					// The wave at the leading edge: a tall sine strip that scrolls.
					<svg
						aria-hidden="true"
						className="slosh-wave"
						preserveAspectRatio="none"
						viewBox="0 0 8 40"
					>
						<path d="M0 0 H3 C7 2.5 7 7.5 3 10 C-1 12.5 -1 17.5 3 20 C7 22.5 7 27.5 3 30 C-1 32.5 -1 37.5 3 40 H0 Z" />
					</svg>
				)}
				<span className="slosh-shine" />
			</div>
		</div>
	);
}
