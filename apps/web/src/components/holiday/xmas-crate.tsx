"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useId } from "react";

import { useHolidayThemeOn } from "@/components/seasons/xmas-motif";
import { crateArt } from "./crate-art";
import "@/seasons.css";
import "@/xmas-season.css";
import "@/unbox.css";
import "@/brand-cards.css";

/**
 * The Christmas crate: the Titan supply crate, gift wrapped. A pine crate
 * tied up in cranberry satin with gold edging, a bow on a lid under fresh
 * snow, a gold wax seal where the ribbons cross, and a gift tag that
 * promises it is not coal. Our own drawing.
 *
 * Made for UnboxStage's `crate.image` (components/unbox): the lid group uses
 * the stage's `unbox-lid` class, so the lid, snow, bow and tag blow off in the
 * burst, and the seams use `unbox-seams`, so the best item's light leaks out
 * knock by knock, exactly as on the plain crate.
 */
export function XmasCrate({ className }: { className?: string }) {
	const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const id = (name: string) => `xmas-crate-${name}-${uid}`;
	const url = (name: string) => `url(#${id(name)})`;
	return (
		<svg
			aria-hidden="true"
			className={cn("unbox-crate-art xmas-crate", className)}
			focusable="false"
			viewBox="0 0 220 220"
		>
			<defs>
				<linearGradient id={id("plank")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#c98b4e" />
					<stop offset="1" stopColor="#9c6233" />
				</linearGradient>
				<linearGradient id={id("plank2")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#bd7f44" />
					<stop offset="1" stopColor="#925a2d" />
				</linearGradient>
				<linearGradient id={id("rim")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#bf8448" />
					<stop offset="1" stopColor="#845026" />
				</linearGradient>
				<linearGradient id={id("post")} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stopColor="#4d2f17" />
					<stop offset="0.45" stopColor="#7b4e28" />
					<stop offset="1" stopColor="#43280f" />
				</linearGradient>
				{/* Satin: dark edges, a sheen down the middle. */}
				<linearGradient id={id("satinV")} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stopColor="#6e0a22" />
					<stop offset="0.28" stopColor="#b5153c" />
					<stop offset="0.5" stopColor="#e0496b" />
					<stop offset="0.72" stopColor="#b5153c" />
					<stop offset="1" stopColor="#6e0a22" />
				</linearGradient>
				<linearGradient id={id("satinH")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#6e0a22" />
					<stop offset="0.3" stopColor="#b5153c" />
					<stop offset="0.5" stopColor="#dc4366" />
					<stop offset="0.72" stopColor="#b5153c" />
					<stop offset="1" stopColor="#6e0a22" />
				</linearGradient>
				<linearGradient id={id("snow")} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#ffffff" />
					<stop offset="1" stopColor="#e4f1fb" />
				</linearGradient>
				<radialGradient cx="0.38" cy="0.32" id={id("gold")} r="0.75">
					<stop offset="0" stopColor="#fff0bf" />
					<stop offset="0.5" stopColor="#e6b04a" />
					<stop offset="1" stopColor="#9a6517" />
				</radialGradient>
			</defs>

			<g className="xmas-crate-body">
				{/* Skid */}
				<rect fill="#4f321b" height="8" rx="1.5" width="164" x="28" y="190" />
				{/* Planks */}
				<rect fill={url("plank")} height="31" width="148" x="36" y="96" />
				<rect fill={url("plank2")} height="31" width="148" x="36" y="128" />
				<rect fill={url("plank")} height="31" width="148" x="36" y="160" />
				<g
					fill="none"
					opacity="0.3"
					stroke="#5b3417"
					strokeLinecap="round"
					strokeWidth="0.7"
				>
					<path d="M52 104c20-3 30 3 44 1M128 106c16-2 28 2 44-1" />
					<path d="M52 119c18 2 30-2 44 0M126 118c20 2 30-3 46-1" />
					<path d="M54 168c18-2 26 2 42 0M128 172c18 2 30-3 44 0" />
					<path d="M52 182c22 2 30-2 44 0M128 183c16-2 28 2 42 0" />
				</g>
				<rect fill="#000" height="5" opacity="0.22" width="148" x="36" y="96" />
				<rect fill="#2a170a" height="1.6" width="148" x="36" y="126.4" />
				<rect fill="#2a170a" height="1.6" width="148" x="36" y="158.4" />
				{/* Wooden corner posts */}
				<rect fill={url("post")} height="94" width="13" x="36" y="96" />
				<rect fill={url("post")} height="94" width="13" x="171" y="96" />
				<g fill="#2b1a0c" opacity="0.8">
					<circle cx="42.5" cy="108" r="1.6" />
					<circle cx="42.5" cy="178" r="1.6" />
					<circle cx="177.5" cy="108" r="1.6" />
					<circle cx="177.5" cy="178" r="1.6" />
				</g>

				{/* Light from inside, between the planks */}
				<g className="unbox-seams">
					<path
						className="unbox-seam-halo"
						d="M49 127.2h50M121 127.2h50M49 159.2h50M121 159.2h50"
					/>
					<path d="M49 127.2h50M121 127.2h50M49 159.2h50M121 159.2h50" />
				</g>

				{/* The ribbon round the box: down the front, across the middle. */}
				<rect fill={url("satinV")} height="94" width="22" x="99" y="96" />
				<rect fill={url("satinH")} height="18" width="150" x="35" y="135" />
				<g stroke="#e9c46a" strokeWidth="1.1">
					<path d="M100.2 96v39M119.8 96v39M100.2 153v37M119.8 153v37" />
					<path d="M35 136.2h65M120 136.2h65M35 151.8h65M120 151.8h65" />
				</g>
				{/* A little snow settled on the ribbon's ledge and the skid */}
				<path
					d="M36 135c6-3 12-2 16 0s10-2 14 0M150 135c6-3 12-1 16 0s10-3 18 0"
					fill="none"
					stroke="#f7fbff"
					strokeLinecap="round"
					strokeWidth="2.2"
				/>
				<path
					d="M28 190c10-5 22-4 30-1s18-4 26-1M140 190c10-4 20-3 28-1s16-3 24 1"
					fill="none"
					stroke="#f7fbff"
					strokeLinecap="round"
					strokeWidth="3"
				/>

				{/* The gold wax seal where the ribbons cross */}
				<g transform="translate(110 144)">
					<path
						d="M0-15.5C3-15.8 5.5-14 8-13S13.6-10 14-6.6 13.4-1.4 14.6 1.6 13 8 10 10 5.4 14.4 1.4 14.6-4.5 13.6-7.4 12-12.8 8.5-13.4 5-12 0-13 -3.6-10.6-9.4-7-11.4-3-15.2 0-15.5Z"
						fill={url("gold")}
					/>
					<circle
						fill="none"
						opacity="0.5"
						r="9.5"
						stroke="#7a4e10"
						strokeWidth="1.3"
					/>
					<g stroke="#7a4e10" strokeLinecap="round" strokeWidth="1.5">
						<path d="M0-7v14M-6-3.5l12 7M-6 3.5l12-7" />
					</g>
					<g
						opacity="0.55"
						stroke="#fff6d6"
						strokeLinecap="round"
						strokeWidth="0.6"
					>
						<path d="M0.5-6.5v14M-5.5-3l12 7M-5.5 4l12-7" />
					</g>
				</g>
			</g>

			{/* The lid: everything on it blows off in the burst. */}
			<g className="unbox-lid xmas-crate-lid">
				<polygon fill="#b77c43" points="32,78 188,78 168,56 52,56" />
				<rect
					fill={url("rim")}
					height="19"
					rx="1.5"
					width="164"
					x="28"
					y="77"
				/>
				<rect
					fill="#000"
					height="1.5"
					opacity="0.25"
					width="164"
					x="28"
					y="94.5"
				/>
				{/* Ribbon over the rim */}
				<rect fill={url("satinV")} height="19" width="22" x="99" y="77" />
				<path d="M100.2 77v19M119.8 77v19" stroke="#e9c46a" strokeWidth="1.1" />

				{/* Fresh snow on the lid, its shadow, and drips over the rim */}
				<path
					d="M30 82C27 72 40 62 54 58 66 47 84 50 97 49 110 41 132 44 143 50 158 48 174 55 182 63 192 68 195 78 189 84 186 88 182 86 180 90 177 94 173 90 171 85H152C150 91 146 93 143 87H106C103 92 99 93 97 86H72C69 90 64 92 62 86H44C40 89 31 89 30 82Z"
					fill="#c4dcee"
					transform="translate(0 2.5)"
				/>
				<path
					d="M30 82C27 72 40 62 54 58 66 47 84 50 97 49 110 41 132 44 143 50 158 48 174 55 182 63 192 68 195 78 189 84 186 88 182 86 180 90 177 94 173 90 171 85H152C150 91 146 93 143 87H106C103 92 99 93 97 86H72C69 90 64 92 62 86H44C40 89 31 89 30 82Z"
					fill={url("snow")}
				/>
				<path
					d="M60 58C70 52 82 53 92 53M120 47c10 0 18 3 24 6"
					fill="none"
					opacity="0.9"
					stroke="#ffffff"
					strokeLinecap="round"
					strokeWidth="2"
				/>
				<g fill="#ffffff">
					<circle cx="76" cy="66" r="1" />
					<circle cx="150" cy="68" r="1.2" />
					<circle cx="128" cy="60" r="0.8" />
				</g>

				{/* The tag's string, from the bow to the tag's hole */}
				<path
					d="M114 52C130 58 144 76 150 99"
					fill="none"
					stroke="#e9c46a"
					strokeWidth="1"
				/>
				{/* The gift tag */}
				<g transform="rotate(14 162 112)">
					<path
						d="M146 98h28a2 2 0 0 1 2 2v26a2 2 0 0 1-2 2h-28l-7-7v-16Z"
						fill="#f6ead2"
						stroke="#b98d4a"
						strokeWidth="0.8"
					/>
					<circle cx="146.5" cy="113" fill="#8a6a3a" r="1.6" />
					<text
						className="xmas-crate-tag"
						fill="#7a5a2c"
						fontSize="5.6"
						letterSpacing="0.8"
						textAnchor="middle"
						x="161"
						y="109"
					>
						DEFINITELY
					</text>
					<text
						className="xmas-crate-tag"
						fill="#7a0a25"
						fontSize="9.6"
						textAnchor="middle"
						x="161"
						y="121"
					>
						NOT COAL
					</text>
				</g>

				{/* The bow on top: two loops, two tails, a knot */}
				<g transform="translate(110 50)">
					<path d="M-4 4-22 34-14 31-10 39 2 7Z" fill="#760a25" />
					<path d="M4 4 20 33 12 31 9 38-2 7Z" fill="#9c1032" />
					<path d="M-3 0C-18-22-46-20-42-2-38 14-14 10-3 3Z" fill="#b5153c" />
					<path d="M3 0C18-22 46-20 42-2 38 14 14 10 3 3Z" fill="#a3122f" />
					<path
						d="M-8-3C-18-13-32-14-35-5M8-3C18-13 32-14 35-5"
						fill="none"
						opacity="0.45"
						stroke="#ff9fb2"
						strokeLinecap="round"
						strokeWidth="2"
					/>
					<path
						d="M-3 0C-18-22-46-20-42-2-38 14-14 10-3 3ZM3 0C18-22 46-20 42-2 38 14 14 10 3 3Z"
						fill="none"
						stroke="#e9c46a"
						strokeOpacity="0.55"
						strokeWidth="0.9"
					/>
					<rect fill="#c81d45" height="14" rx="4" width="12" x="-6" y="-6" />
					<rect
						fill="#fff"
						height="2.4"
						opacity="0.35"
						rx="1.2"
						width="7"
						x="-3.5"
						y="-4"
					/>
					{/* Snow on the loops */}
					<path
						d="M-38-8c4-4 10-5 14-3M26-11c4-1 9 0 12 3"
						fill="none"
						stroke="#f7fbff"
						strokeLinecap="round"
						strokeWidth="2.4"
					/>
				</g>
			</g>

			{/* The seam under the lid glows brightest */}
			<g className="unbox-seams unbox-seam-lid">
				<path className="unbox-seam-halo" d="M34 95.4h152" />
				<path d="M34 95.4h152" />
			</g>
		</svg>
	);
}

/**
 * The crate art for an opening, for UnboxStage's `crate.image`: the Christmas
 * crate when the chest is named for the season, or for any crate while the
 * holiday theme is on (crateArt). Undefined: the stage draws its own crate.
 */
export function useXmasCrateImage(
	name: string | null | undefined
): ReactNode | undefined {
	const holiday = useHolidayThemeOn();
	return crateArt(name, { holiday }) === "xmas" ? <XmasCrate /> : undefined;
}
