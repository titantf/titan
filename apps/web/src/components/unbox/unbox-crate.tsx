"use client";

// The crate of the unbox stage: the lit pit it stands in, the drawn crate
// (pine planks, steel lid and posts, seams that glow knock by knock) and the
// burst of sparks, splinters and embers when the lid pops.
import type { CSSProperties, ReactNode } from "react";
import { useId, useState } from "react";

interface Piece {
	kind: "spark" | "splinter" | "ember";
	style: CSSProperties;
}

/** The burst: streaks of light, splinters of the lid, slow embers. */
function seedBurst(): Piece[] {
	const pieces: Piece[] = [];
	const rnd = (a: number, b: number) => a + Math.random() * (b - a);
	for (let i = 0; i < 22; i += 1) {
		pieces.push({
			kind: "spark",
			style: {
				"--a": `${((360 / 22) * i + rnd(-7, 7)).toFixed(1)}deg`,
				"--d": `${Math.round(rnd(120, 230))}px`,
				"--delay": `${Math.round(rnd(0, 70))}ms`,
				"--dur": `${Math.round(rnd(520, 760))}ms`,
				"--len": `${Math.round(rnd(18, 42))}px`,
				"--c": i % 3 === 0 ? "var(--rar-hi)" : "var(--rar)",
			} as CSSProperties,
		});
	}
	for (let i = 0; i < 10; i += 1) {
		// Splinters go up and out with the lid, then fall.
		const angle = rnd(-160, -20);
		const rad = (angle * Math.PI) / 180;
		const dist = rnd(70, 150);
		pieces.push({
			kind: "splinter",
			style: {
				"--x": `${(Math.cos(rad) * dist).toFixed(1)}px`,
				"--y": `${(Math.sin(rad) * dist).toFixed(1)}px`,
				"--fall": `${Math.round(rnd(140, 220))}px`,
				"--r": `${Math.round(rnd(-540, 540))}deg`,
				"--delay": `${Math.round(rnd(0, 60))}ms`,
				"--dur": `${Math.round(rnd(900, 1200))}ms`,
				"--w": `${rnd(3, 5).toFixed(1)}px`,
				"--h": `${Math.round(rnd(9, 16))}px`,
			} as CSSProperties,
		});
	}
	for (let i = 0; i < 16; i += 1) {
		const angle = rnd(0, 360);
		const rad = (angle * Math.PI) / 180;
		const dist = rnd(50, 170);
		pieces.push({
			kind: "ember",
			style: {
				"--x": `${(Math.cos(rad) * dist).toFixed(1)}px`,
				"--y": `${(Math.sin(rad) * dist * 0.8 - 30).toFixed(1)}px`,
				"--fall": `${Math.round(rnd(30, 90))}px`,
				"--r": "0deg",
				"--delay": `${Math.round(rnd(40, 200))}ms`,
				"--dur": `${Math.round(rnd(1300, 2000))}ms`,
				"--s": `${rnd(3, 6.5).toFixed(1)}px`,
				"--c": i % 2 ? "var(--rar-hi)" : "var(--rar)",
			} as CSSProperties,
		});
	}
	return pieces;
}

/** The lit floor and the crate on it (custom art or the drawn crate). */
export function CratePit({
	crate,
}: {
	crate?: { name: string; image?: ReactNode };
}) {
	return (
		<div className="unbox-pit">
			<span aria-hidden="true" className="unbox-floor" />
			<span aria-hidden="true" className="unbox-floor-glow" />
			<span aria-hidden="true" className="unbox-crate-glow" />
			<div
				aria-label={crate?.name ?? "Crate"}
				className="unbox-crate"
				data-custom={crate?.image ? "" : undefined}
				role="img"
			>
				{crate?.image ? (
					<span className="unbox-crate-image">{crate.image}</span>
				) : (
					<CrateArt />
				)}
			</div>
		</div>
	);
}

export function Burst() {
	const [pieces] = useState(seedBurst);
	return (
		<div aria-hidden="true" className="unbox-burst">
			<span className="unbox-flash" />
			<span className="unbox-ring" />
			<span className="unbox-ring" data-late="" />
			{pieces.map((p, i) => (
				<i
					className={`unbox-${p.kind}`}
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed set of pieces
					key={i}
					style={p.style}
				/>
			))}
		</div>
	);
}

/**
 * The crate: pine planks, a steel-capped lid with a hasp, steel corner posts
 * and rivets, TITAN stencilled across the middle plank. The seams are drawn
 * twice, once as a dark gap and once as light, which the stage turns up
 * knock by knock.
 */
function CrateArt() {
	const uid = useId().replace(/[^a-zA-Z0-9_-]/gu, "");
	const id = (name: string) => `unbox-${name}-${uid}`;
	const url = (name: string) => `url(#${id(name)})`;
	return (
		<svg aria-hidden="true" className="unbox-crate-art" viewBox="0 0 220 196">
			<defs>
				<linearGradient id={id("plank")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#cf9456" />
					<stop offset="1" stopColor="#a56a36" />
				</linearGradient>
				<linearGradient id={id("plank2")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#c48849" />
					<stop offset="1" stopColor="#9a612f" />
				</linearGradient>
				<linearGradient id={id("top")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#b98048" />
					<stop offset="1" stopColor="#e2ad70" />
				</linearGradient>
				<linearGradient id={id("rim")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#c4884b" />
					<stop offset="1" stopColor="#8a5629" />
				</linearGradient>
				<linearGradient id={id("steel")} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stopColor="#3f474e" />
					<stop offset="0.35" stopColor="#a3acb3" />
					<stop offset="0.6" stopColor="#6c757c" />
					<stop offset="1" stopColor="#363d43" />
				</linearGradient>
				<mask id={id("cut")}>
					<rect fill="#fff" height="40" width="220" x="0" y="108" />
					{/* The stencil's bridge: a cut across the letters. */}
					<rect fill="#000" height="1.6" width="220" x="0" y="123.6" />
				</mask>
			</defs>

			<g className="unbox-crate-body">
				{/* Skid */}
				<rect fill="#5a3a20" height="8" rx="1.5" width="164" x="28" y="171" />
				{/* Planks */}
				<rect fill={url("plank")} height="31" width="152" x="34" y="77" />
				<rect fill={url("plank2")} height="31" width="152" x="34" y="109" />
				<rect fill={url("plank")} height="31" width="152" x="34" y="141" />
				{/* Grain and knots */}
				<g
					fill="none"
					opacity="0.32"
					stroke="#5b3417"
					strokeLinecap="round"
					strokeWidth="0.7"
				>
					<path d="M50 85c22-3 46 4 70 1s34-4 50 0" />
					<path d="M52 99c30 2 52-4 80-1s26 3 36 0" />
					<path d="M50 116c18 2 30-3 52-1" />
					<path d="M126 135c16-2 28 2 44-1" />
					<path d="M50 150c26-3 40 3 66 0s36-2 52 1" />
					<path d="M54 164c34 2 58-3 112-1" />
				</g>
				<ellipse
					cx="148"
					cy="117"
					fill="#6b4020"
					opacity="0.55"
					rx="3.4"
					ry="1.7"
				/>
				<ellipse
					cx="74"
					cy="156"
					fill="#6b4020"
					opacity="0.45"
					rx="2.6"
					ry="1.3"
				/>
				{/* The lid's shadow on the top plank */}
				<rect fill="#000" height="5" opacity="0.2" width="152" x="34" y="77" />
				{/* Plank gaps */}
				<rect fill="#2a170a" height="1.6" width="152" x="34" y="107.4" />
				<rect fill="#2a170a" height="1.6" width="152" x="34" y="139.4" />

				{/* Stencil */}
				<g className="unbox-stencil-ink">
					<text
						className="unbox-stencil"
						fontSize="7"
						letterSpacing="2.4"
						textAnchor="middle"
						x="110"
						y="97"
					>
						HYPE SUPPLY
					</text>
					<text
						className="unbox-stencil"
						fontSize="21"
						letterSpacing="3.5"
						mask={url("cut")}
						textAnchor="middle"
						x="111.5"
						y="132"
					>
						TITAN
					</text>
					<text
						className="unbox-stencil"
						fontSize="6.5"
						letterSpacing="1.8"
						textAnchor="middle"
						x="110"
						y="160"
					>
						NO. 2026
					</text>
				</g>

				{/* Steel corner posts and rivets */}
				<rect fill={url("steel")} height="96" width="14" x="34" y="77" />
				<rect fill={url("steel")} height="96" width="14" x="172" y="77" />
				<g fill="#d9dfe3" stroke="#2b3136" strokeWidth="0.8">
					<circle cx="41" cy="90" r="2.1" />
					<circle cx="41" cy="124" r="2.1" />
					<circle cx="41" cy="158" r="2.1" />
					<circle cx="179" cy="90" r="2.1" />
					<circle cx="179" cy="124" r="2.1" />
					<circle cx="179" cy="158" r="2.1" />
				</g>
				{/* The hasp's staple on the body */}
				<rect
					fill={url("steel")}
					height="10"
					rx="1.5"
					width="12"
					x="104"
					y="77"
				/>

				{/* Light from inside, between the planks */}
				<g className="unbox-seams">
					<path className="unbox-seam-halo" d="M48 108.2h124M48 140.2h124" />
					<path d="M48 108.2h124M48 140.2h124" />
				</g>
			</g>

			<g className="unbox-lid">
				{/* Top face, planked */}
				<polygon fill={url("top")} points="30,58 190,58 170,34 50,34" />
				<g opacity="0.35" stroke="#5b3417" strokeWidth="0.9">
					<path d="M83.3 58 89.6 34" />
					<path d="M136.7 58 130.4 34" />
				</g>
				<polygon
					fill="#fff"
					opacity="0.12"
					points="50,34 170,34 174,39 46,39"
				/>
				{/* Front rim */}
				<rect
					fill={url("rim")}
					height="19"
					rx="1.5"
					width="168"
					x="26"
					y="57"
				/>
				<rect
					fill="#000"
					height="1.5"
					opacity="0.25"
					width="168"
					x="26"
					y="74.5"
				/>
				{/* Steel caps */}
				<rect
					fill={url("steel")}
					height="19"
					rx="1.5"
					width="16"
					x="26"
					y="57"
				/>
				<rect
					fill={url("steel")}
					height="19"
					rx="1.5"
					width="16"
					x="178"
					y="57"
				/>
				<g fill="#d9dfe3" stroke="#2b3136" strokeWidth="0.8">
					<circle cx="34" cy="66.5" r="2.1" />
					<circle cx="186" cy="66.5" r="2.1" />
				</g>
				{/* Hasp */}
				<rect
					fill={url("steel")}
					height="20"
					rx="2"
					stroke="#2b3136"
					strokeWidth="0.6"
					width="18"
					x="101"
					y="62"
				/>
				<rect fill="#1e2327" height="4.5" rx="1" width="7" x="106.5" y="75" />
			</g>

			{/* The seam under the lid glows brightest */}
			<g className="unbox-seams unbox-seam-lid">
				<path className="unbox-seam-halo" d="M32 76.4h156" />
				<path d="M32 76.4h156" />
			</g>
		</svg>
	);
}
