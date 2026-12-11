import { cn } from "@hype/ui/lib/utils";

const BLU = "#5885a2";
const BLU_DARK = "#35566b";
const IRON = "#2a2f36";
const STEEL = "#9aa4ad";
const TEAM_RED = "#b8383b";

/**
 * The payload: a finned bomb lying on a BLU cart, with a lamp on a pole.
 * Seen from the side, nose to the right (the way it rolls).
 */
export function Cart({
	className,
	lit = true,
}: {
	className?: string;
	/** The lamp is on while the cart can still move. */
	lit?: boolean;
}) {
	return (
		<svg
			aria-hidden="true"
			className={cn("block size-full overflow-visible", className)}
			viewBox="0 0 96 72"
		>
			<ellipse cx="48" cy="68" fill="#000" opacity="0.16" rx="42" ry="4" />
			<path
				d="M84 36V16"
				stroke={STEEL}
				strokeLinecap="round"
				strokeWidth="3"
			/>
			<circle
				cx="84"
				cy="12"
				fill={lit ? "#ffd24a" : STEEL}
				r="5"
				stroke={IRON}
				strokeWidth="2"
			/>
			<path
				d="M22 13 8 5v34l14-8z"
				fill={STEEL}
				stroke={IRON}
				strokeWidth="2"
			/>
			<path
				d="M30 9h30a13 13 0 0 1 0 26H30a13 13 0 0 1 0-26z"
				fill={IRON}
				stroke="#000"
				strokeOpacity="0.35"
				strokeWidth="1"
			/>
			<path d="M52 9h7v26h-7z" fill={TEAM_RED} />
			<path
				d="M27 16h20"
				fill="none"
				opacity="0.5"
				stroke="#fff"
				strokeLinecap="round"
				strokeWidth="2.5"
			/>
			<path
				d="M8 36h80l-9 20H17z"
				fill={BLU}
				stroke={BLU_DARK}
				strokeLinejoin="round"
				strokeWidth="2.5"
			/>
			<path d="M14 42h68l-1.6 4H15.6z" fill="#efe3c6" opacity="0.9" />
			<g fill={IRON}>
				<circle cx="28" cy="60" r="8" />
				<circle cx="68" cy="60" r="8" />
			</g>
			<g fill={STEEL}>
				<circle cx="28" cy="60" r="3" />
				<circle cx="68" cy="60" r="3" />
			</g>
		</svg>
	);
}
