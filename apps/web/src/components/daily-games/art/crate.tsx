import { cn } from "@hype/ui/lib/utils";

import type { Haul } from "../rules/supply-drop";

const WOOD = { dark: "#74491f", light: "#cf9a5c", mid: "#a9743a" } as const;
const CREAM = "#efe3c6";
const TEAM_RED = "#b8383b";
const DISPLAY_FONT = { fontFamily: "var(--font-display)" } as const;

/** Where the gems sit on top of the open crate, by haul. */
const GEMS: Record<Haul, [x: number, y: number, scale: number][]> = {
	big: [
		[36, 45, 1],
		[84, 46, 1],
		[49, 38, 1.15],
		[72, 39, 1.15],
		[60, 30, 1.35],
	],
	good: [
		[45, 44, 1],
		[75, 44, 1],
		[60, 36, 1.2],
	],
	small: [[60, 42, 1.1]],
};

function Gem({ x, y, scale }: { x: number; y: number; scale: number }) {
	return (
		<g transform={`translate(${x} ${y}) scale(${scale})`}>
			<path
				d="M-9 0-5-7H5L9 0 0 10z"
				fill="#3fb0cb"
				stroke="#1c6f86"
				strokeLinejoin="round"
				strokeWidth="1.3"
			/>
			<path d="M-5-7H5L2 0H-2z" fill="#a7e6f3" />
		</g>
	);
}

/**
 * A supply crate with a stencilled number. Closed until `haul` is known;
 * then the lid swings up and the gems of that haul show over the rim.
 */
export function Crate({
	number,
	haul = null,
	className,
}: {
	number: number;
	/** What the crate held, once the server has said so. */
	haul?: Haul | null;
	className?: string;
}) {
	const open = haul !== null;
	const moving =
		"transition-[transform,opacity] duration-500 ease-out [transform-box:fill-box] motion-reduce:transition-none";
	return (
		<svg
			aria-hidden="true"
			className={cn("block size-full overflow-visible", className)}
			viewBox="0 0 120 120"
		>
			<ellipse cx="60" cy="111" fill="#000" opacity="0.16" rx="50" ry="6" />
			<path d="M17 46h86v14H17z" fill="#2b1d10" />
			<g
				className={moving}
				style={{
					opacity: open ? 1 : 0,
					transform: open ? "translateY(0)" : "translateY(14px)",
				}}
			>
				{(haul ? GEMS[haul] : []).map(([x, y, scale]) => (
					<Gem key={`${x}-${y}`} scale={scale} x={x} y={y} />
				))}
			</g>
			<path d="M14 50h92v58H14z" fill={WOOD.light} />
			<path
				d="M37 60v38M60 60v38M83 60v38"
				fill="none"
				stroke={WOOD.mid}
				strokeWidth="1.6"
			/>
			<path
				d="M14 50h92v10H14zM14 98h92v10H14zM14 60h10v38H14zM96 60h10v38H96z"
				fill={WOOD.mid}
			/>
			<path
				d="M14 50h92v58H14z"
				fill="none"
				stroke={WOOD.dark}
				strokeLinejoin="round"
				strokeWidth="2"
			/>
			<g fill={WOOD.dark}>
				<circle cx="19" cy="55" r="1.4" />
				<circle cx="101" cy="55" r="1.4" />
				<circle cx="19" cy="103" r="1.4" />
				<circle cx="101" cy="103" r="1.4" />
			</g>
			<circle
				cx="60"
				cy="79"
				fill={CREAM}
				r="14"
				stroke={WOOD.dark}
				strokeWidth="2"
			/>
			<text
				fill={TEAM_RED}
				fontSize="20"
				fontWeight="800"
				style={DISPLAY_FONT}
				textAnchor="middle"
				x="60"
				y="86"
			>
				{number}
			</text>
			<g
				className={moving}
				style={{
					transform: open ? "translateY(-10px) rotate(-30deg)" : "none",
					transformOrigin: "0% 100%",
				}}
			>
				<path
					d="M10 39h100v13H10z"
					fill={WOOD.mid}
					stroke={WOOD.dark}
					strokeLinejoin="round"
					strokeWidth="2"
				/>
				<path d="M34 39v13M86 39v13" stroke={WOOD.dark} strokeWidth="1.6" />
			</g>
		</svg>
	);
}
