// The small drawings on a calendar door: its number, painted by hand, and
// the paper cut-out of what was behind it. SVG children, no hooks.
import { round1, XMAS } from "../shared/season";

export type GlyphKind =
	| "credits"
	| "gems"
	| "luckycoins"
	| "chest"
	| "item"
	| "flair"
	| "plus";

/** Hand-painted numerals: single strokes in a 10 by 14 box. */
const DIGITS: Record<string, string> = {
	"0": "M5 1.2 C1.7 1.2 1 5 1 7.1 C1 10.6 2.3 12.9 5 12.9 C7.9 12.9 9 10.1 9 7 C9 3.9 8.2 1.2 5 1.2 Z",
	"1": "M2.3 3.9 L5.6 1.2 L5.3 12.8",
	"2": "M1.6 3.9 C2.2 1.7 4 1 5.4 1.1 C7.6 1.2 8.8 2.8 8.5 4.8 C8.2 7 4.5 9.5 1.4 12.7 L9 12.4",
	"3": "M1.8 2.2 C3.5 0.9 8.3 0.9 8.2 3.9 C8.1 6 5.6 6.6 4 6.7 C6.2 6.6 8.9 7.6 8.8 9.9 C8.7 12.6 4 13.6 1.4 11.8",
	"4": "M6.8 12.9 L7 1.2 L1.2 9.2 L9.2 9",
	"5": "M8.4 1.3 L2.6 1.5 L2 6.4 C3.4 5.4 8.6 5.2 8.7 9 C8.8 12.4 4.4 13.8 1.4 11.6",
	"6": "M7.8 1.4 C4.6 2 1.6 5.4 1.4 9 C1.3 11.6 3 13 5 12.9 C7.2 12.8 8.8 11.4 8.7 9.2 C8.6 7.2 7 6.2 5.2 6.3 C3.4 6.4 1.9 7.6 1.5 9",
	"7": "M1.4 1.6 L8.8 1.3 C6.6 4.6 4.6 8.6 3.8 12.9",
	"8": "M5 6.4 C2.8 6 1.8 4.9 1.9 3.6 C2 2 3.4 1.1 5 1.1 C6.7 1.1 8 2.1 8 3.6 C8 5 6.9 6 5 6.4 C2.6 6.9 1.3 8.2 1.3 9.9 C1.3 11.8 2.9 12.9 5 12.9 C7.2 12.9 8.8 11.8 8.7 9.8 C8.6 8.1 7.2 6.9 5 6.4 Z",
	"9": "M8.5 5 C8.2 7 6.6 7.8 5 7.8 C3 7.8 1.4 6.6 1.4 4.6 C1.4 2.5 3 1.1 5 1.1 C7.2 1.1 8.6 2.6 8.6 5 C8.6 8.6 6.8 11.8 2.6 12.8",
};
const ADVANCE = 9.4;

/** A door number painted by hand, centred on (cx, cy). */
export function PaintedNumber({
	value,
	cx,
	cy,
	scale = 1,
	tilt = 0,
	colour,
	className,
}: {
	value: number;
	cx: number;
	cy: number;
	scale?: number;
	tilt?: number;
	colour: string;
	className?: string;
}) {
	const digits = String(value).split("");
	const width = (digits.length - 1) * ADVANCE + 10;
	return (
		<g
			className={className}
			fill="none"
			stroke={colour}
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			transform={`translate(${round1(cx)} ${round1(cy)}) rotate(${tilt}) scale(${scale})`}
		>
			{digits.map((digit, i) => (
				<path
					d={DIGITS[digit] ?? ""}
					// biome-ignore lint/suspicious/noArrayIndexKey: the digits of one number never reorder
					key={i}
					transform={`translate(${round1(-width / 2 + i * ADVANCE)} -7)`}
				/>
			))}
		</g>
	);
}

/** A small paper cut-out of what was behind the door, centred on (0, 0). */
export function Glyph({ kind }: { kind: GlyphKind }) {
	const ink = XMAS.emberInk;
	const light = XMAS.warmPale;
	switch (kind) {
		case "credits":
			return (
				<>
					<circle fill={ink} r="8.5" />
					<circle fill="none" r="5.2" stroke={light} strokeWidth="1.4" />
				</>
			);
		case "gems":
			return (
				<>
					<path d="M-8.5 -3 L-4.5 -8.5 L4.5 -8.5 L8.5 -3 L0 9 Z" fill={ink} />
					<path
						d="M-8.5 -3 L8.5 -3 M-4.5 -8.5 L-2 -3 L0 9 L2 -3 L4.5 -8.5"
						fill="none"
						stroke={light}
						strokeWidth="1"
					/>
				</>
			);
		case "luckycoins":
			return (
				<>
					<circle cx="-3.6" cy="-5" fill={ink} r="3.9" />
					<circle cx="3.6" cy="-5" fill={ink} r="3.9" />
					<circle cx="-3.6" cy="1.6" fill={ink} r="3.9" />
					<circle cx="3.6" cy="1.6" fill={ink} r="3.9" />
					<path
						d="M0 0 Q1.5 6 5.5 9.5"
						fill="none"
						stroke={ink}
						strokeLinecap="round"
						strokeWidth="2"
					/>
				</>
			);
		case "chest":
			return (
				<>
					<path d="M-9.5 -1.5 Q-9.5 -9 0 -9 Q9.5 -9 9.5 -1.5 Z" fill={ink} />
					<rect fill={ink} height="9.5" rx="1.2" width="19" x="-9.5" y="-0.3" />
					<rect fill={light} height="5" rx="0.8" width="3.6" x="-1.8" y="-3" />
				</>
			);
		case "plus":
			return (
				<>
					<path
						d="M0 -9.5 L8.5 -6.2 L8.5 0.8 Q8.5 6.8 0 10 Q-8.5 6.8 -8.5 0.8 L-8.5 -6.2 Z"
						fill={ink}
					/>
					<path
						d="M0 -4.6 V4.6 M-4.6 0 H4.6"
						fill="none"
						stroke={light}
						strokeLinecap="round"
						strokeWidth="2.2"
					/>
				</>
			);
		case "flair":
			return (
				<>
					<path d="M-4.5 1 L-7 10 L-2.8 7.4 L-0.4 10.4 L0.6 2 Z" fill={ink} />
					<path d="M4.5 1 L7 10 L2.8 7.4 L0.4 10.4 L-0.6 2 Z" fill={ink} />
					<circle cy="-3.2" fill={ink} r="6.6" />
					<circle cy="-3.2" fill={light} r="2.6" />
				</>
			);
		default:
			return (
				<>
					<rect fill={ink} height="10.5" width="16" x="-8" y="-2" />
					<rect fill={ink} height="4.4" rx="0.8" width="19" x="-9.5" y="-6.6" />
					<rect fill={light} height="15" width="2.8" x="-1.4" y="-6.6" />
					<circle cx="-3" cy="-9" fill={ink} r="2.8" />
					<circle cx="3" cy="-9" fill={ink} r="2.8" />
				</>
			);
	}
}
