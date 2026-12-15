// Birthday hats (@hype/contracts/flair-birthday): a party cone a year, each
// year drawn differently. Same box and rules as the other hats: a 40 x 30
// view box on the avatar's top edge, colours from `--hat-a` to `--hat-d`
// (flair-birthday.css), shade and shine from flair-hats.css. Moving parts are
// `.flair-part`, so lists pause them and reduced motion stills them.
import type { ReactNode } from "react";

const SHADE = "var(--hat-shade)";
const SHINE = "var(--hat-shine)";

/** A cone from the brim (y = 29) up to the tip at `tip`, with shade and shine. */
function Cone({ tip = 4.5 }: { tip?: number }) {
	return (
		<>
			<path d={`M10.5 29L29.5 29L20 ${tip}Z`} fill="var(--hat-a)" />
			<path d={`M20 ${tip}L29.5 29L25.6 29Z`} fill={SHADE} />
			<path d={`M20 ${tip}L13.2 29L14.6 29Z`} fill={SHINE} />
		</>
	);
}

/** Points of a five-point star around (cx, cy). */
function star(cx: number, cy: number, r: number): string {
	const pts: string[] = [];
	for (let i = 0; i < 10; i += 1) {
		const radius = i % 2 === 0 ? r : r * 0.45;
		const a = (Math.PI / 5) * i - Math.PI / 2;
		pts.push(
			`${(cx + radius * Math.cos(a)).toFixed(2)} ${(cy + radius * Math.sin(a)).toFixed(2)}`
		);
	}
	return `M${pts.join("L")}Z`;
}

/** Bits of confetti: x, y, rotation, colour. */
const CONFETTI: [number, number, number, string][] = [
	[5, 13, 25, "var(--hat-b)"],
	[34.5, 9, -30, "var(--hat-d)"],
	[33, 20, 50, "var(--hat-c)"],
	[7.5, 4.5, -15, "var(--hat-d)"],
];

/** Sprinkles on the frosted cone: x, y, rotation, colour. */
const SPRINKLES: [number, number, number, string][] = [
	[17, 20, 30, "var(--hat-b)"],
	[22, 17, -40, "var(--hat-c)"],
	[19, 12.5, 70, "var(--hat-d)"],
	[23.4, 22.4, 15, "var(--hat-c)"],
	[15.6, 23.8, -20, "var(--hat-d)"],
	[20.6, 22.6, 80, "var(--hat-b)"],
];

export const BIRTHDAY_HAT_SHAPES: Record<string, ReactNode> = {
	/* 2026 Confetti Cone: pink, gold stripes, a frill, falling confetti. */
	"birthday-2026": (
		<>
			<Cone />
			<path
				d="M12.8 25L25.4 20M15.4 18L22.8 13M17.9 11L20.9 8.2"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="2.2"
			/>
			{[11, 14, 17, 20, 23, 26, 29].map((x) => (
				<circle cx={x} cy="29" fill="var(--hat-d)" key={x} r="1.9" />
			))}
			<circle cx="20" cy="4.5" fill="var(--hat-c)" r="3.2" />
			<circle cx="19" cy="3.4" fill={SHINE} r="1.1" />
			{/* The tilt sits on a group: on the moving rect, the CSS
			    transform-origin (fill-box centre) would also apply to a
			    `rotate(r x y)` attribute and move the bit off the hat. */}
			{CONFETTI.map(([x, y, r, fill], i) => (
				<g key={`${x}-${y}`} transform={`rotate(${r} ${x} ${y})`}>
					<rect
						className="flair-part flair-bday-confetti"
						fill={fill}
						height="1.3"
						rx="0.3"
						style={{ animationDelay: `${i * -0.7}s` }}
						width="2.6"
						x={x - 1.3}
						y={y - 0.65}
					/>
				</g>
			))}
		</>
	),

	/* 2027 Candle Cone: teal polka dots, a lit candle on the tip. */
	"birthday-2027": (
		<>
			<Cone tip={6.5} />
			{[
				[16, 24, 1.4],
				[22.5, 21.5, 1.3],
				[19, 16, 1.2],
				[24.6, 26, 1.2],
				[14.2, 27.4, 1],
				[21, 11.4, 1],
			].map(([cx, cy, r]) => (
				<circle cx={cx} cy={cy} fill="var(--hat-c)" key={`${cx}-${cy}`} r={r} />
			))}
			<rect fill="var(--hat-b)" height="3" rx="1.5" width="21" x="9.5" y="27" />
			<rect
				fill="var(--hat-c)"
				height="6"
				rx="0.6"
				width="2.6"
				x="18.7"
				y="1"
			/>
			<path
				d="M18.7 2.4L21.3 1.2M18.7 4.6L21.3 3.4"
				stroke="var(--hat-d)"
				strokeWidth="0.9"
			/>
			<path
				className="flair-part flair-bday-flame"
				d="M20 -4.2C21.8 -1.6 22 0.2 20 1.2C18 0.2 18.2 -1.6 20 -4.2Z"
				fill="oklch(0.85 0.16 80)"
			/>
			<path
				d="M20 -1.6C20.8 -0.6 20.8 0.4 20 0.8C19.2 0.4 19.2 -0.6 20 -1.6Z"
				fill="oklch(0.97 0.05 95)"
			/>
		</>
	),

	/* 2028 Streamer Cone: violet, a zigzag band, streamers out of the top. */
	"birthday-2028": (
		<>
			<Cone />
			<path
				d="M15 20L17 17L19 20L21 17L23 20L25 17"
				fill="none"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.7"
			/>
			<path
				d="M12.4 25.6H27.6"
				stroke="var(--hat-c)"
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<rect
				fill="var(--hat-b)"
				height="2.6"
				rx="1.3"
				width="20.4"
				x="9.8"
				y="27.4"
			/>
			<g
				className="flair-part flair-bday-sway"
				fill="none"
				strokeLinecap="round"
				strokeWidth="1.5"
			>
				<path
					d="M20 4.5C16 3 15.5 -0.5 11.5 0.4C9.5 0.9 9 -1 10 -2"
					stroke="var(--hat-c)"
				/>
				<path
					d="M20 4.5C20.5 0.5 23.5 -0.5 24 -3.5C24.3 -5 26 -5.4 26.8 -4.4"
					stroke="var(--hat-d)"
				/>
				<path
					d="M20 4.5C24 3.5 26.5 6 30 3.8C31.6 2.8 33 3.6 32.8 5"
					stroke="var(--hat-b)"
				/>
			</g>
			<circle cx="20" cy="4.5" fill="var(--hat-b)" r="1.8" />
		</>
	),

	/* 2029 Starlight Cone: midnight blue, gold stars, a star on top. */
	"birthday-2029": (
		<>
			<Cone tip={6} />
			<path d={star(16.4, 23.6, 1.6)} fill="var(--hat-b)" />
			<path
				className="flair-part flair-twinkle"
				d={star(22.6, 19.6, 1.4)}
				fill="var(--hat-b)"
			/>
			<path d={star(19.2, 14.2, 1.2)} fill="var(--hat-c)" />
			<path
				className="flair-part flair-twinkle"
				d={star(24.6, 25.6, 1.1)}
				fill="var(--hat-c)"
				style={{ animationDelay: "-1.2s" }}
			/>
			<circle cx="18.6" cy="19.4" fill="var(--hat-c)" r="0.5" />
			<circle cx="21.4" cy="10.8" fill="var(--hat-b)" r="0.45" />
			<circle cx="13.8" cy="27" fill="var(--hat-b)" r="0.45" />
			<path
				d="M10 28.4H30"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<circle
				className="flair-part flair-bday-glow"
				cx="20"
				cy="3.2"
				fill="var(--hat-d)"
				r="5"
			/>
			<path d={star(20, 3.4, 4.2)} fill="var(--hat-b)" />
		</>
	),

	/* 2030 Frosted Cone: cream, pink icing dripping off the brim, a cherry. */
	"birthday-2030": (
		<>
			<Cone tip={5} />
			{SPRINKLES.map(([x, y, r, fill]) => (
				<rect
					fill={fill}
					height="0.85"
					key={`${x}-${y}`}
					rx="0.42"
					transform={`rotate(${r} ${x} ${y})`}
					width="2.3"
					x={x - 1.15}
					y={y - 0.42}
				/>
			))}
			<path
				d="M9.8 26.2C12 24.6 14 24.6 16 25.6C18 24.4 22 24.4 24 25.6C26 24.6 28 24.6 30.2 26.2L30.2 28Q29.2 28.8 28.2 28.2L28.2 30.2A1.1 1.1 0 0 1 26 30.2L26 28.6Q22.5 29.4 19.5 28.6L19.5 29.4A1 1 0 0 1 17.5 29.4L17.5 28.6Q15 28.4 13.6 28.4L13.6 31A1.2 1.2 0 0 1 11.2 31L11.2 28.4Q10.2 28.4 9.8 28Z"
				fill="var(--hat-b)"
			/>
			<path
				d="M11.5 25.9C13 25.3 14.4 25.4 15.4 26"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="0.8"
			/>
			<path
				d="M20 1.4Q21 -1.4 23.6 -2"
				fill="none"
				stroke="oklch(0.55 0.13 140)"
				strokeLinecap="round"
				strokeWidth="0.9"
			/>
			<circle cx="20" cy="3.6" fill="oklch(0.58 0.21 22)" r="2.7" />
			<circle cx="19" cy="2.6" fill={SHINE} r="0.8" />
		</>
	),
};
