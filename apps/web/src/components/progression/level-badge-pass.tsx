import { formatNumberFull } from "@/lib/format";

import { LevelNumber } from "./level-badge-number";

/*
 * Battle pass level badge: a pass ticket in pass gold, notched at both sides,
 * with the stub torn along a dotted line. The number sits on the ticket; small
 * sizes show a star instead.
 */

const TICKET =
	"M10 6H38A4 4 0 0 1 42 10V19A5 5 0 0 0 42 29V40A4 4 0 0 1 38 44H10A4 4 0 0 1 6 40V29A5 5 0 0 0 6 19V10A4 4 0 0 1 10 6Z";
const STAR =
	"M24 15L26.6 21.2L33 21.6L28 25.8L29.6 32L24 28.6L18.4 32L20 25.8L15 21.6L21.4 21.2Z";
const LIGHT = "oklch(0.84 0.14 85)";
const DARK = "oklch(0.52 0.13 55)";

export function passLabel(level: number): string {
	return `Battle pass level ${formatNumberFull(Math.max(1, Math.floor(level) || 1))}`;
}

export function PassTicket({
	id,
	level,
	showNumber,
}: {
	id: string;
	level: number;
	showNumber: boolean;
}) {
	return (
		<>
			<defs>
				<linearGradient id={`${id}-p`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={LIGHT} />
					<stop offset="1" stopColor={DARK} />
				</linearGradient>
			</defs>
			<path d={TICKET} fill={`url(#${id}-p)`} />
			<path
				d="M10 6H38A4 4 0 0 1 42 10V15C30 12 18 12 6 15V10A4 4 0 0 1 10 6Z"
				fill="white"
				opacity={0.18}
			/>
			<path
				d="M6 36H42"
				stroke="white"
				strokeDasharray="1.6 2.2"
				strokeLinecap="round"
				strokeOpacity={0.55}
				strokeWidth={1.2}
			/>
			{showNumber ? (
				<LevelNumber level={level} outline={DARK} y={29} />
			) : (
				<path d={STAR} fill="white" opacity={0.92} />
			)}
		</>
	);
}
