import type { SantaPaper } from "@hype/contracts/secret-santa";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

/**
 * The drawn wrapping papers. Each is a small SVG pattern; the colours are the
 * page tokens of secret-santa.css, so a paper looks the same in light and dark.
 */
function PaperPattern({ id, paper }: { id: string; paper: SantaPaper }) {
	switch (paper) {
		case "candy":
			return (
				<pattern
					height="18"
					id={id}
					patternTransform="rotate(35)"
					patternUnits="userSpaceOnUse"
					width="18"
				>
					<rect fill="var(--sd-cream)" height="18" width="18" />
					<rect fill="var(--sd-wax)" height="18" width="7" />
					<rect fill="var(--sd-pine)" height="18" width="1.5" x="11.5" />
				</pattern>
			);
		case "pine":
			return (
				<pattern height="26" id={id} patternUnits="userSpaceOnUse" width="26">
					<rect fill="var(--sd-pine)" height="26" width="26" />
					<path
						d="M6 16 L6 6 M6 8 L3 11 M6 8 L9 11 M6 11 L2.5 14.5 M6 11 L9.5 14.5"
						fill="none"
						stroke="var(--sd-cream)"
						strokeLinecap="round"
						strokeWidth="1.1"
					/>
					<circle cx="19" cy="20" fill="var(--sd-wax)" r="1.8" />
				</pattern>
			);
		case "frost":
			return (
				<pattern height="20" id={id} patternUnits="userSpaceOnUse" width="20">
					<rect fill="var(--sd-frost)" height="20" width="20" />
					<circle cx="5" cy="5" fill="var(--sd-cream)" r="1.6" />
					<circle cx="15" cy="15" fill="var(--sd-cream)" r="1.1" />
					<path
						d="M15 2 L15 8 M12 5 L18 5"
						stroke="var(--sd-cream)"
						strokeLinecap="round"
						strokeWidth="1"
					/>
				</pattern>
			);
		case "tartan":
			return (
				<pattern height="24" id={id} patternUnits="userSpaceOnUse" width="24">
					<rect fill="var(--sd-wax)" height="24" width="24" />
					<rect fill="var(--sd-wax-shade)" height="24" width="8" x="8" />
					<rect
						fill="var(--sd-wax-shade)"
						height="8"
						opacity="0.7"
						width="24"
						y="8"
					/>
					<rect
						fill="var(--sd-pine)"
						height="24"
						opacity="0.8"
						width="1.5"
						x="3"
					/>
					<rect
						fill="var(--sd-cream)"
						height="1.2"
						opacity="0.75"
						width="24"
						y="20"
					/>
				</pattern>
			);
		default:
			return (
				<pattern height="22" id={id} patternUnits="userSpaceOnUse" width="22">
					<rect fill="var(--sd-paper)" height="22" width="22" />
					<path
						d="M3 5 L7 6 M14 15 L18 14 M9 19 L12 18"
						stroke="var(--sd-paper-shade)"
						strokeLinecap="round"
						strokeWidth="1"
					/>
				</pattern>
			);
	}
}

/**
 * A hand-drawn parcel: wrapped in the chosen paper, tied with twine, closed
 * with a wax seal. `wrapping` plays the wrap once (twine drawn, seal lands),
 * `open` lifts the lid. Decoration: the caller labels what it stands for.
 */
export function ParcelArt({
	paper,
	className,
	wrapping = false,
	open = false,
	sealed = true,
}: {
	paper: SantaPaper;
	className?: string;
	wrapping?: boolean;
	open?: boolean;
	/** Draw the twine and the seal (false: loose paper, nothing wrapped yet). */
	sealed?: boolean;
}) {
	const id = `sd-paper-${useId().replaceAll(":", "")}`;
	return (
		<svg
			aria-hidden="true"
			className={cn("sd-parcel", className)}
			data-open={open}
			data-wrapping={wrapping}
			viewBox="0 0 200 190"
		>
			<defs>
				<PaperPattern id={id} paper={paper} />
			</defs>
			{/* Shadow on the desk. */}
			<ellipse
				cx="100"
				cy="176"
				fill="var(--sd-night-deep)"
				opacity="0.55"
				rx="78"
				ry="9"
			/>
			<g className="sd-paper-body">
				{/* The box. */}
				<path
					d="M30 84 L170 84 L166 172 Q100 177 34 172 Z"
					fill={`url(#${id})`}
				/>
				<path
					d="M30 84 L170 84 L166 172 Q100 177 34 172 Z"
					fill="var(--sd-night-deep)"
					opacity="0.12"
				/>
				{/* The lid, a little wider than the box. */}
				<g className="sd-lid">
					<path
						d="M22 58 Q100 52 178 58 L176 88 Q100 93 24 88 Z"
						fill={`url(#${id})`}
					/>
					<path
						d="M24 80 Q100 85 176 80 L176 88 Q100 93 24 88 Z"
						fill="var(--sd-night-deep)"
						opacity="0.18"
					/>
				</g>
			</g>
			{sealed ? (
				<>
					{/* Twine: once round each way, knotted on top. */}
					<path
						className="sd-twine-line"
						d="M100 56 L100 175"
						fill="none"
						pathLength={1}
						stroke="var(--sd-twine)"
						strokeLinecap="round"
						strokeWidth="4.5"
					/>
					<path
						className="sd-twine-line"
						d="M31 122 Q100 128 169 122"
						fill="none"
						pathLength={1}
						stroke="var(--sd-twine)"
						strokeLinecap="round"
						strokeWidth="4.5"
					/>
					<path
						className="sd-twine-line"
						d="M100 56 C84 30 62 34 70 48 C76 58 92 56 100 56 C108 56 124 58 130 48 C138 34 116 30 100 56"
						fill="none"
						pathLength={1}
						stroke="var(--sd-twine-shade)"
						strokeLinecap="round"
						strokeWidth="4"
					/>
					{/* Wax seal with a pressed T. */}
					<g className="sd-seal">
						<path
							d="M100 106 C112 104 120 112 118 124 C120 136 110 142 100 140 C88 143 80 134 82 123 C79 112 90 104 100 106 Z"
							fill="var(--sd-wax)"
						/>
						<path
							d="M93 116 L107 116 M100 116 L100 131"
							fill="none"
							stroke="var(--sd-wax-shade)"
							strokeLinecap="round"
							strokeWidth="3.2"
						/>
					</g>
				</>
			) : null}
		</svg>
	);
}

/** A small square swatch of a paper, for the paper picker. */
export function PaperSwatch({
	paper,
	className,
}: {
	paper: SantaPaper;
	className?: string;
}) {
	const id = `sd-swatch-${useId().replaceAll(":", "")}`;
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 48 48">
			<defs>
				<PaperPattern id={id} paper={paper} />
			</defs>
			<rect fill={`url(#${id})`} height="48" rx="8" width="48" />
			<path
				d="M24 0 L24 48 M0 24 L48 24"
				stroke="var(--sd-twine)"
				strokeWidth="3"
			/>
		</svg>
	);
}
