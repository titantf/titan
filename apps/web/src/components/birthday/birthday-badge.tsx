import { cn } from "@hype/ui/lib/utils";

/**
 * The cake drawn in ink on the badge fill: plate, a two-layer cake with a
 * drip of icing, one candle and its flame. Our own drawing, 16 x 16.
 */
export function CakeGlyph({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			fill="currentColor"
			viewBox="0 0 16 16"
		>
			<path
				className="birthday-flame"
				d="M8 .6c.9 1 1.3 1.8 1.3 2.4A1.3 1.3 0 0 1 8 4.3 1.3 1.3 0 0 1 6.7 3C6.7 2.4 7.1 1.6 8 .6Z"
			/>
			<rect height="3.2" rx=".5" width="1.4" x="7.3" y="4.6" />
			<path
				d="M3.4 7.6h9.2a1 1 0 0 1 1 1v1.1c-.6.5-1.1.5-1.6 0-.6-.5-1.1-.5-1.6 0-.6.5-1.1.5-1.7 0-.5-.5-1.1-.5-1.6 0-.6.5-1.1.5-1.7 0-.5-.5-1-.5-1.5 0-.4.4-.8.5-1.1.3V8.6a1 1 0 0 1 1-1Z"
				opacity=".55"
			/>
			<path d="M2.4 10.9c.6.3 1.2.2 1.8-.3.5-.4.9-.4 1.4 0 .7.6 1.4.6 2 0 .5-.4.9-.4 1.4 0 .7.6 1.4.6 2 0 .5-.4.9-.4 1.4 0 .6.5 1.2.6 1.8.3v2.2H2.4Z" />
			<rect height="1.3" rx=".65" width="13.6" x="1.2" y="13.8" />
		</svg>
	);
}

/**
 * Birthday badge beside a player's name on their birthday (their own time
 * zone, server side in services/core/birthday.ts). A small round chip of the
 * 2026 accent colours on a strip four chips wide that drifts slowly, so only
 * a couple of colours show at once, with the cake in ink. `label` adds the
 * word for roomy places such as the profile header. Styles: birthday.css.
 */
export function BirthdayBadge({
	className,
	label = false,
}: {
	className?: string;
	label?: boolean;
}) {
	return (
		<span
			aria-label="Birthday today"
			className={cn(
				"birthday-fill birthday-chip",
				label ? "birthday-chip--label" : "birthday-chip--dot",
				className
			)}
			role="img"
			title="It's their birthday today"
		>
			<CakeGlyph className="birthday-chip__cake" />
			{label ? <span aria-hidden="true">Birthday</span> : null}
		</span>
	);
}
