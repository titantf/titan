import type { LegendGlyph } from "./legends-data";

/**
 * The emblem sewn on each banner, drawn in a 40 by 40 box with the current
 * colour. Simple shapes so they still read at the size of a thumbnail.
 */
export function LegendGlyphArt({ glyph }: { glyph: LegendGlyph }) {
	switch (glyph) {
		case "sun":
			return (
				<g
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeWidth="3"
				>
					<circle cx="20" cy="20" fill="currentColor" r="7" stroke="none" />
					<path d="M20 3v6M20 31v6M3 20h6M31 20h6M8 8l4 4M28 28l4 4M32 8l-4 4M12 28l-4 4" />
				</g>
			);
		case "safe":
			return (
				<g fill="none" stroke="currentColor" strokeWidth="3">
					<rect height="30" rx="3" width="30" x="5" y="5" />
					<circle cx="20" cy="20" r="7" />
					<path d="M20 13v-2M27 20h2M20 27v2M13 20h-2" strokeLinecap="round" />
					<circle cx="20" cy="20" fill="currentColor" r="2" stroke="none" />
				</g>
			);
		case "compass":
			return (
				<g fill="none" stroke="currentColor" strokeWidth="3">
					<circle cx="20" cy="20" r="15" />
					<path
						d="M20 8l4 12-4 12-4-12z"
						fill="currentColor"
						strokeLinejoin="round"
					/>
				</g>
			);
		case "ticket":
			return (
				<g
					fill="none"
					stroke="currentColor"
					strokeLinejoin="round"
					strokeWidth="3"
				>
					<path d="M5 12h30v5a3 3 0 0 0 0 6v5H5v-5a3 3 0 0 0 0-6z" />
					<path
						d="M20 15l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z"
						fill="currentColor"
						strokeWidth="1"
					/>
				</g>
			);
		case "tent":
			return (
				<g
					fill="none"
					stroke="currentColor"
					strokeLinejoin="round"
					strokeWidth="3"
				>
					<path d="M4 34L20 6l16 28z" />
					<path d="M20 34l-5-10h10z" fill="currentColor" />
				</g>
			);
		case "fuse":
			return (
				<g
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeWidth="3"
				>
					<circle cx="17" cy="23" fill="currentColor" r="11" stroke="none" />
					<path d="M25 15c3-4 6-5 9-4" />
					<path d="M34 5v3M37 9h-3M31 6l2 2" strokeWidth="2" />
				</g>
			);
		case "heart":
			return (
				<path
					d="M20 34S5 25 5 14a8 8 0 0 1 15-4 8 8 0 0 1 15 4c0 11-15 20-15 20z"
					fill="currentColor"
				/>
			);
		default:
			return null;
	}
}

/** The titan crest: a shield with the colossus' crown. */
export function TitanCrest() {
	return (
		<g>
			<path
				d="M0 -46 L38 -34 L34 6 C30 30 12 42 0 50 C-12 42 -30 30 -34 6 L-38 -34 Z"
				fill="#2a2623"
				stroke="#e9c47a"
				strokeWidth="3"
			/>
			<path
				d="M-20 -14 L-12 -26 L0 -16 L12 -26 L20 -14 L16 2 L-16 2 Z"
				fill="#e9c47a"
			/>
			<rect fill="#e9c47a" height="26" rx="2" width="8" x="-4" y="6" />
		</g>
	);
}
