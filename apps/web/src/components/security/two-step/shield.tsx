import { cn } from "@hype/ui/lib/utils";

const LEFT_HALF = "M30.5 5.2 7 13.4V34c0 15.4 9.4 26.3 23.5 32.6z";
const RIGHT_HALF = "M33.5 5.2 57 13.4V34c0 15.4-9.4 26.3-23.5 32.6z";
/** Keyhole: a round head on a tapered slot, centred on the split. */
const KEYHOLE =
	"M32 24a6.5 6.5 0 0 0-3.4 12l-2 10.5h10.8l-2-10.5A6.5 6.5 0 0 0 32 24z";

/**
 * The two-step shield: two halves, one for each step. The left half is the
 * Steam sign-in and is always filled in the player's accent. The right half
 * is the code from the authenticator app: filled when it is on, an empty
 * dashed outline when it is off, so "off" reads as half a shield.
 * Decorative: the text next to it carries the state, so it is hidden from
 * screen readers.
 */
export function TwoStepShield({
	state,
	className,
}: {
	/** "locked": too many wrong codes, drawn without the accent. */
	state: "on" | "off" | "locked";
	className?: string;
}) {
	const on = state === "on";
	return (
		<svg
			aria-hidden="true"
			className={cn("h-[4.5rem] w-16 shrink-0", className)}
			fill="none"
			viewBox="0 0 64 72"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path
				className={state === "locked" ? "fill-foreground/25" : "fill-brand"}
				d={LEFT_HALF}
			/>
			{state === "off" ? (
				<path
					className="stroke-muted-foreground"
					d={RIGHT_HALF}
					strokeDasharray="4 4"
					strokeLinejoin="round"
					strokeWidth="2"
				/>
			) : (
				<path
					className={on ? "fill-brand" : "fill-foreground/25"}
					d={RIGHT_HALF}
					opacity={on ? 0.72 : 1}
				/>
			)}
			{state === "off" ? null : (
				<path
					className={on ? "fill-brand-foreground" : "fill-background"}
					d={KEYHOLE}
				/>
			)}
			{state === "locked" ? (
				<path
					className="stroke-destructive"
					d="M14 58 50 16"
					strokeLinecap="round"
					strokeWidth="4"
				/>
			) : null}
		</svg>
	);
}
