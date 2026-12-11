import { cn } from "@hype/ui/lib/utils";

const TEAM = { blu: "#5885a2", red: "#b8383b" } as const;
const STEEL = { dark: "#55626c", light: "#c3ccd3", mid: "#9aa7b1" } as const;
const DISPLAY_FONT = { fontFamily: "var(--font-display)" } as const;

/**
 * The door of a resupply locker: vents, a number plate, a handle and a team
 * stripe. It fills its box; the box decides the size.
 */
export function LockerDoor({
	number,
	team = "red",
	className,
}: {
	number: number;
	team?: keyof typeof TEAM;
	className?: string;
}) {
	return (
		<svg
			aria-hidden="true"
			className={cn("block size-full", className)}
			viewBox="0 0 90 120"
		>
			<path d="M0 0h90v120H0z" fill={STEEL.mid} />
			<path d="M4 4h82v112H4z" fill={STEEL.light} />
			<path d="M4 98h82v18H4z" fill={TEAM[team]} />
			<path
				d="M22 16h46M22 24h46M22 32h46"
				stroke={STEEL.dark}
				strokeLinecap="round"
				strokeWidth="3.5"
			/>
			<path d="M30 46h30v24H30z" fill="#efe3c6" stroke={STEEL.dark} />
			<text
				fill={STEEL.dark}
				fontSize="19"
				fontWeight="800"
				style={DISPLAY_FONT}
				textAnchor="middle"
				x="45"
				y="65"
			>
				{number}
			</text>
			<path
				d="M74 52v20"
				stroke={STEEL.dark}
				strokeLinecap="round"
				strokeWidth="5"
			/>
			<path
				d="M4 4h82v112H4z"
				fill="none"
				stroke={STEEL.dark}
				strokeWidth="1.5"
			/>
		</svg>
	);
}
