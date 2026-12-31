import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

/*
 * Christmas decorations drawn for titan.tf (our own art, no Valve art). They
 * render on the server and are hidden by CSS (`.xmas-only` in holiday.css)
 * unless <html> carries `data-season="christmas"`, so no page needs to know
 * the date. All of them are decoration: aria-hidden and never take clicks.
 *
 * The look follows the seasonal touches of Jia Wei's portfolio
 * (portfolio-dex: components/SeasonalCardAccent.tsx, seasonal-separator.tsx).
 */

// A wax seal's scalloped rim: 18 soft bumps around a circle.
function sealRim(cx: number, cy: number, r: number, bumps = 18) {
	let d = "";
	for (let i = 0; i <= bumps * 2; i += 1) {
		const a = (i / (bumps * 2)) * Math.PI * 2;
		const rr = i % 2 === 0 ? r : r * 0.9;
		const x = cx + Math.cos(a) * rr;
		const y = cy + Math.sin(a) * rr;
		d += `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)} `;
	}
	return `${d}Z`;
}

// A six-armed snowflake pressed into the wax: arms with a small V near the tip.
function sealFlake(cx: number, cy: number, r: number) {
	let d = "";
	for (let i = 0; i < 6; i += 1) {
		const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
		const ax = Math.cos(a);
		const ay = Math.sin(a);
		const tipX = cx + ax * r;
		const tipY = cy + ay * r;
		d += `M ${cx} ${cy} L ${tipX.toFixed(2)} ${tipY.toFixed(2)} `;
		const bx = cx + ax * r * 0.58;
		const by = cy + ay * r * 0.58;
		for (const side of [-1, 1]) {
			const b = a + side * 0.75;
			d += `M ${bx.toFixed(2)} ${by.toFixed(2)} L ${(bx + Math.cos(b) * r * 0.32).toFixed(2)} ${(by + Math.sin(b) * r * 0.32).toFixed(2)} `;
		}
	}
	return d;
}

/** A red wax seal with a snowflake pressed in, as an SVG group at (cx, cy). */
function SealGroup({
	cx,
	cy,
	r,
	id,
}: {
	cx: number;
	cy: number;
	r: number;
	id: string;
}) {
	return (
		<g>
			<defs>
				<radialGradient cx="38%" cy="32%" id={`${id}-wax`} r="75%">
					<stop offset="0" stopColor="#d2394b" />
					<stop offset="0.55" stopColor="#a11d30" />
					<stop offset="1" stopColor="#6a0f1d" />
				</radialGradient>
			</defs>
			<path d={sealRim(cx + 0.8, cy + 1.6, r)} fill="rgb(40 6 12 / 0.35)" />
			<path d={sealRim(cx, cy, r)} fill={`url(#${id}-wax)`} />
			<circle
				cx={cx}
				cy={cy}
				fill="none"
				r={r * 0.68}
				stroke="#5e0c18"
				strokeOpacity="0.55"
				strokeWidth={r * 0.09}
			/>
			<circle
				cx={cx - r * 0.05}
				cy={cy - r * 0.07}
				fill="none"
				r={r * 0.68}
				stroke="#f7a7a7"
				strokeOpacity="0.35"
				strokeWidth={r * 0.05}
			/>
			<path
				d={sealFlake(cx, cy, r * 0.48)}
				fill="none"
				stroke="#ffd9d0"
				strokeLinecap="round"
				strokeOpacity="0.7"
				strokeWidth={r * 0.075}
			/>
			<ellipse
				cx={cx - r * 0.35}
				cy={cy - r * 0.45}
				fill="#fff"
				opacity="0.22"
				rx={r * 0.28}
				ry={r * 0.12}
				transform={`rotate(-30 ${cx - r * 0.35} ${cy - r * 0.45})`}
			/>
		</g>
	);
}

/** A standalone wax seal, for headings and badges. */
export function WaxSeal({
	className,
	size = 40,
}: {
	className?: string;
	size?: number;
}) {
	const id = useId().replace(/[^a-zA-Z0-9-]/g, "");
	return (
		<svg
			aria-hidden="true"
			className={cn("xmas-only xmas-seal pointer-events-none", className)}
			height={size}
			viewBox="0 0 48 48"
			width={size}
		>
			<SealGroup cx={24} cy={24} id={id} r={21} />
		</svg>
	);
}

/**
 * A ribbon tied across the top-right corner of a hero, gold stitched, with a
 * wax seal and two tails. Drop it inside a `relative overflow-hidden` block.
 */
export function HolidayRibbonCorner({
	className,
	label = "Christmas Season",
}: {
	className?: string;
	label?: string;
}) {
	const id = useId().replace(/[^a-zA-Z0-9-]/g, "");
	return (
		<svg
			aria-hidden="true"
			className={cn("xmas-only xmas-ribbon-corner", className)}
			viewBox="0 0 220 220"
		>
			<defs>
				<linearGradient id={`${id}-band`} x1="0" x2="1" y1="1" y2="0">
					<stop offset="0" stopColor="#8f1626" />
					<stop offset="0.45" stopColor="#c42a3d" />
					<stop offset="0.55" stopColor="#cf3346" />
					<stop offset="1" stopColor="#8f1626" />
				</linearGradient>
			</defs>
			{/* Shadow the ribbon casts on the hero */}
			<path
				d="M 41 -20 L 91 -20 L 246 135 L 246 185 Z"
				fill="rgb(10 6 8 / 0.22)"
			/>
			{/* The band, edged darker, two rows of gold stitching */}
			<path
				d="M 35 -20 L 85 -20 L 240 135 L 240 185 Z"
				fill={`url(#${id}-band)`}
			/>
			<path
				d="M 35 -20 L 240 185 M 85 -20 L 240 135"
				stroke="#5e0c18"
				strokeOpacity="0.6"
				strokeWidth="2.5"
			/>
			<path
				d="M 41 -20 L 240 179 M 79 -20 L 240 141"
				stroke="#f2c14e"
				strokeDasharray="5 4"
				strokeOpacity="0.9"
				strokeWidth="1.4"
			/>
			<text
				fill="#fff8ee"
				fontSize="12.5"
				fontWeight="800"
				letterSpacing="1.6"
				style={{ fontFamily: "var(--font-display, sans-serif)" }}
				textAnchor="middle"
				transform="translate(157 77) rotate(45) translate(0 4.4)"
			>
				{label.toUpperCase()}
			</text>
			{/* Two tails under the seal, cut in a swallowtail. High on the band, so
			    the words after it end before the edge. */}
			<path d="M 76 42 L 64 84 L 71 80 L 74 88 L 85 48 Z" fill="#a11d30" />
			<path d="M 86 44 L 96 86 L 89 81 L 85 88 L 77 47 Z" fill="#8f1626" />
			<SealGroup cx={80} cy={32} id={id} r={19} />
		</svg>
	);
}

/** A sprig of holly: two leaves and three berries. */
export function HollySprig({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("xmas-only xmas-holly pointer-events-none", className)}
			viewBox="0 0 32 24"
		>
			<path
				d="M15 13 C11 13 8 9 2 10 C4 8 4 6 3 4 C6 5 8 4 9 2 C10 5 13 6 15 6 C14 8 15 10 15 13 Z"
				fill="#2f7d4f"
				stroke="#1d4f32"
				strokeLinejoin="round"
				strokeWidth="0.8"
			/>
			<path
				d="M17 13 C21 13 24 9 30 10 C28 8 28 6 29 4 C26 5 24 4 23 2 C22 5 19 6 17 6 C18 8 17 10 17 13 Z"
				fill="#3a9160"
				stroke="#1d4f32"
				strokeLinejoin="round"
				strokeWidth="0.8"
			/>
			<path
				d="M15 12 Q9 9 4 9.5 M17 12 Q23 9 28 9.5"
				fill="none"
				stroke="#1d4f32"
				strokeOpacity="0.6"
				strokeWidth="0.6"
			/>
			<circle cx="13" cy="16" fill="#c42a3d" r="3.2" />
			<circle cx="19" cy="16" fill="#b0233a" r="3.2" />
			<circle cx="16" cy="20" fill="#d23447" r="3.2" />
			<circle cx="12" cy="15" fill="#fff" opacity="0.5" r="0.9" />
			<circle cx="18" cy="15" fill="#fff" opacity="0.5" r="0.9" />
			<circle cx="15" cy="19" fill="#fff" opacity="0.5" r="0.9" />
		</svg>
	);
}
