"use client";

// Christmas Season reward art for what a player wears: the Santa hat flair,
// the candy cane and fairy light avatar frames, and the snowy nameplate.
// Styles: .xmas-reward* in xmas-season.css.
import { onCircle, Sitter, useUid } from "./reward-art-kit";
import { Tf2Bulb, Tf2LightDefs, Tf2Wire, tf2Tone } from "./tf2-lights";
import "@/seasons.css";
import "@/xmas-season.css";

/** Santa hat flair: cranberry felt, a floppy tip, fur brim, a sprig of holly. */
export function SantaHatArt({ className }: { className?: string }) {
	const u = useUid();
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<defs>
				<linearGradient id={`felt-${u}`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor="#d8284f" />
					<stop offset="0.6" stopColor="#a3122f" />
					<stop offset="1" stopColor="#6e0a22" />
				</linearGradient>
				<linearGradient id={`fur-${u}`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#ffffff" />
					<stop offset="1" stopColor="#d9e8f4" />
				</linearGradient>
			</defs>
			<g transform="rotate(-10 60 70)">
				{/* The felt cone, its tip flopping over to the right */}
				<path
					d="M24 82C28 58 38 34 58 24 74 16 92 20 100 34 103 40 102 50 98 56 96 46 90 40 82 42 76 44 78 62 86 82Z"
					fill={`url(#felt-${u})`}
				/>
				<path
					d="M44 46C50 36 58 30 68 28"
					fill="none"
					opacity="0.35"
					stroke="#ff9fb2"
					strokeLinecap="round"
					strokeWidth="3"
				/>
				{/* Pompom */}
				<circle cx="98" cy="62" fill={`url(#fur-${u})`} r="10" />
				<g fill="#c9dbea">
					<circle cx="94" cy="66" r="1.4" />
					<circle cx="101" cy="58" r="1.2" />
					<circle cx="102" cy="66" r="1" />
				</g>
				{/* Fur brim, lumpy */}
				<path
					d="M18 84C18 76 24 74 30 76 34 72 40 73 44 76 48 72 55 72 58 76 62 72 69 72 72 76 76 72 83 73 86 77 92 74 98 77 98 84 100 92 94 96 88 94 84 98 77 98 72 95 68 98 61 99 57 95 52 98 46 98 42 95 37 98 30 97 27 94 20 96 16 90 18 84Z"
					fill={`url(#fur-${u})`}
				/>
				<g fill="#c9dbea">
					<circle cx="30" cy="86" r="1.4" />
					<circle cx="48" cy="90" r="1.2" />
					<circle cx="66" cy="85" r="1.4" />
					<circle cx="84" cy="90" r="1.2" />
				</g>
				{/* Holly on the brim */}
				<g transform="translate(26 70)">
					<path
						d="M8 8C5 3 2 5 0 2 0 5-2 6-3 6 0 8-1 10-2 11 1 12 3 11 4 13 5 10 7 11 8 8Z"
						fill="#1d7049"
						stroke="#0b2f21"
						strokeWidth="0.8"
					/>
					<path
						d="M8 8C11 3 14 5 16 2 16 5 18 6 19 6 16 8 17 10 18 11 15 12 13 11 12 13 11 10 9 11 8 8Z"
						fill="#15583c"
						stroke="#0b2f21"
						strokeWidth="0.8"
					/>
					<circle cx="6.5" cy="10" fill="#c81d45" r="2.4" />
					<circle cx="10" cy="10.5" fill="#b5153c" r="2.4" />
					<circle cx="8.2" cy="7" fill="#d8284f" r="2.4" />
				</g>
			</g>
		</svg>
	);
}

/** Candy cane frame: a striped ring with a bow at the bottom. */
export function CandyCaneFrameArt({ className }: { className?: string }) {
	const u = useUid();
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<defs>
				<pattern
					height="10"
					id={`cane-${u}`}
					patternTransform="rotate(40)"
					patternUnits="userSpaceOnUse"
					width="10"
				>
					<rect fill="#fbf7f2" height="10" width="10" />
					<rect fill="#c81d45" height="10" width="4.5" />
					<rect fill="#2f8a5a" height="10" width="1.2" x="6.6" />
				</pattern>
			</defs>
			<Sitter />
			<circle
				cx="60"
				cy="60"
				fill="none"
				r="38"
				stroke={`url(#cane-${u})`}
				strokeWidth="9"
			/>
			<circle
				cx="60"
				cy="60"
				fill="none"
				opacity="0.35"
				r="40.5"
				stroke="#fff"
				strokeDasharray="30 220"
				strokeDashoffset="-150"
				strokeLinecap="round"
				strokeWidth="2"
			/>
			<circle
				cx="60"
				cy="60"
				fill="none"
				opacity="0.25"
				r="33.5"
				stroke="#000"
				strokeWidth="1"
			/>
			{/* The bow */}
			<g transform="translate(60 98)">
				<path d="M-3 3-12 20-7 18-4 23 1 5Z" fill="#760a25" />
				<path d="M3 3 12 19 7 17 5 22-1 5Z" fill="#9c1032" />
				<path d="M-2 0C-10-11-24-10-22 0-20 8-9 7-2 2Z" fill="#b5153c" />
				<path d="M2 0C10-11 24-10 22 0 20 8 9 7 2 2Z" fill="#a3122f" />
				<rect fill="#c81d45" height="9" rx="2.5" width="8" x="-4" y="-4" />
			</g>
		</svg>
	);
}

/**
 * Fairy lights frame: a string of TF2 Festivizer lights (tf2-lights.tsx) round
 * the avatar, fifteen bulbs pointing outward, the colours in the game's order.
 */
export function FairyLightsFrameArt({ className }: { className?: string }) {
	const u = useUid();
	const count = 15;
	const bulbs = Array.from({ length: count }, (_, i) => {
		const a = (i / count) * Math.PI * 2 - Math.PI / 2;
		return {
			...onCircle(60, 60, 40 + (i % 2 ? 1.5 : -1.5), a),
			// Local +y (the bulb's tip) turned to point away from the middle
			angle: (a * 180) / Math.PI - 90 + (i % 2 ? 8 : -8),
		};
	});
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<Tf2LightDefs id={u} />
			<Sitter r={31} />
			<Tf2Wire d={smoothLoop(bulbs)} width={1.3} />
			{bulbs.map((b, i) => (
				<Tf2Bulb
					angle={b.angle}
					id={u}
					key={`${b.x}-${b.y}`}
					size={3}
					tone={tf2Tone(i)}
					x={b.x}
					y={b.y}
				/>
			))}
		</svg>
	);
}

/** A closed curve through the points (Catmull-Rom as cubic Beziers). */
function smoothLoop(points: { x: number; y: number }[]) {
	const n = points.length;
	const at = (i: number) => points[(i + n) % n] ?? { x: 0, y: 0 };
	const f = (v: number) => v.toFixed(2);
	let d = `M${f(at(0).x)} ${f(at(0).y)}`;
	for (let i = 0; i < n; i += 1) {
		const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
		const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
		const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
		d += `C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
	}
	return `${d}Z`;
}

/** Snowy nameplate: a pine plate, snow along its top, icicles beneath. */
export function SnowyNameplateArt({ className }: { className?: string }) {
	const u = useUid();
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<defs>
				<linearGradient id={`plate-${u}`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#1d7049" />
					<stop offset="1" stopColor="#0b2f21" />
				</linearGradient>
			</defs>
			<rect
				fill={`url(#plate-${u})`}
				height="34"
				rx="9"
				stroke="#e9c46a"
				strokeOpacity="0.7"
				strokeWidth="1.2"
				width="104"
				x="8"
				y="46"
			/>
			{/* Icicles */}
			<path
				d="M22 79l2 9 2-9M40 79l1.5 6 1.5-6M70 79l2.5 11 2.5-11M92 79l1.5 6 1.5-6"
				fill="#dcecf8"
				stroke="#dcecf8"
				strokeLinejoin="round"
				strokeWidth="1.2"
			/>
			{/* Snow on top */}
			<path
				d="M10 50C10 44 16 41 22 42 26 38 33 38 37 41 42 37 50 37 54 41 60 37 68 38 72 41 78 37 86 38 90 42 96 39 104 40 108 44 112 46 112 52 108 52H12C10 52 10 51 10 50Z"
				fill="#f7fbff"
			/>
			<text
				className="xmas-reward-plate-name"
				fill="#f7fbff"
				fontSize="13"
				textAnchor="middle"
				x="60"
				y="70"
			>
				Kazotsky Kid
			</text>
		</svg>
	);
}
