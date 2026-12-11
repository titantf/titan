// The hat rack: more avatar hats in the spirit of the game's hats (classic hat
// types a mercenary might wear), drawn by us in inline SVG. Original drawings
// with our own names; none copies one of Valve's items. Same box and rules as
// the first hats in hat-art.tsx: a 40 x 30 view box that sits on the avatar's top
// edge, colours from `--hat-a`, `--hat-b`, `--hat-c` (flair-hats.css), and two
// shared tones for depth, `--hat-shade` and `--hat-shine`.
import type { ReactNode } from "react";

const SHADE = "var(--hat-shade)";
const SHINE = "var(--hat-shine)";

export const RACK_HAT_SHAPES: Record<string, ReactNode> = {
	antlers: (
		<>
			<g
				fill="none"
				stroke="var(--hat-a)"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="2.6"
			>
				<path d="M13 21L9.5 9.5L11 3M10.6 13L5 9.5L3.5 5M10 11.2L14.5 6.5" />
				<path d="M27 21L30.5 9.5L29 3M29.4 13L35 9.5L36.5 5M30 11.2L25.5 6.5" />
			</g>
			<path
				d="M5 27Q20 15 35 27"
				fill="none"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="3.4"
			/>
			<circle cx="9.5" cy="23" fill="var(--hat-c)" r="2.2" />
			<circle cx="30.5" cy="23" fill="var(--hat-c)" r="2.2" />
		</>
	),
	bearskin: (
		<>
			<path
				d="M10.5 27C8.5 15 10 2 20 1.5C30 2 31.5 15 29.5 27Z"
				fill="var(--hat-a)"
			/>
			<path
				d="M14 6C15 4 17 3 19 3M12.5 12C13 10 14 9 15.5 8.5M24 5.5C25.5 6.5 26.5 8 27 10"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.3"
			/>
			<path d="M29 9C33 9 34 13 31 16L29.5 15Z" fill="var(--hat-b)" />
			<path
				d="M10.5 27Q20 24.5 29.5 27L29.5 29Q20 26.5 10.5 29Z"
				fill={SHADE}
			/>
			<path
				d="M11 23Q20 30 29 23"
				fill="none"
				stroke="var(--hat-c)"
				strokeWidth="1.6"
			/>
		</>
	),
	beret: (
		<>
			<path
				d="M5 22.5C3.5 15 12 9.5 22 10C32 10.5 38 15 35.5 20.5C33.5 24 26 22.5 20 23.5C13 24.5 6.5 26 5 22.5Z"
				fill="var(--hat-a)"
			/>
			<path
				d="M9 14.5C13 11.5 18 11 22 11.3"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<path d="M9 23Q20 20 31 22.2L31 25.2Q20 23 9 26Z" fill="var(--hat-b)" />
			<path
				d="M22 10.2L23 6.8"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="1.8"
			/>
		</>
	),
	bowler: (
		<>
			<path d="M11 22C11 7.5 29 7.5 29 22Z" fill="var(--hat-a)" />
			<path
				d="M14.5 14C15 11.5 17 10 19.5 9.7"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<rect fill="var(--hat-b)" height="3.6" width="18" x="11" y="18.5" />
			<path
				d="M4.5 24Q20 19 35.5 24Q35.5 27.2 31.5 26.6Q20 24.2 8.5 26.6Q4.5 27.2 4.5 24Z"
				fill="var(--hat-a)"
			/>
			<path d="M8.5 26.6Q20 24.2 31.5 26.6Q20 25.4 8.5 26.6Z" fill={SHADE} />
		</>
	),
	bucket: (
		<>
			<path d="M10.5 21L12 10.5Q20 8 28 10.5L29.5 21Z" fill="var(--hat-a)" />
			<path
				d="M12 13.5Q20 11.5 28 13.5"
				fill="none"
				stroke="var(--hat-c)"
				strokeDasharray="1.4 1.2"
				strokeWidth="0.8"
			/>
			<path
				d="M5 26.5L9.5 20L30.5 20L35 26.5Q20 29 5 26.5Z"
				fill="var(--hat-b)"
			/>
			<path
				d="M7.5 25.3Q20 27.2 32.5 25.3"
				fill="none"
				stroke="var(--hat-c)"
				strokeDasharray="1.4 1.2"
				strokeWidth="0.8"
			/>
			<path d="M9.5 20L30.5 20L31.2 21.5L8.8 21.5Z" fill={SHADE} />
		</>
	),
	"cat-ears": (
		<>
			<path d="M7 25L8.5 6L19 18Z" fill="var(--hat-a)" />
			<path d="M33 25L31.5 6L21 18Z" fill="var(--hat-a)" />
			<path d="M9.5 20L10.4 10.5L16 17.5Z" fill="var(--hat-b)" />
			<path d="M30.5 20L29.6 10.5L24 17.5Z" fill="var(--hat-b)" />
			<path
				d="M5 27Q20 16 35 27"
				fill="none"
				stroke="var(--hat-c)"
				strokeLinecap="round"
				strokeWidth="3"
			/>
		</>
	),
	cone: (
		<>
			<path d="M13 25L18 2.5L22 2.5L27 25Z" fill="var(--hat-a)" />
			<path d="M16.4 10L23.6 10L24.3 13L15.7 13Z" fill="var(--hat-c)" />
			<path d="M14.7 17.5L25.3 17.5L26 20.5L14 20.5Z" fill="var(--hat-c)" />
			<path d="M18 2.5L19.2 2.5L14.8 25L13 25Z" fill={SHINE} />
			<rect fill="var(--hat-b)" height="4" rx="1.2" width="26" x="7" y="24" />
		</>
	),
	"field-helmet": (
		<>
			<path d="M5 25C5 7.5 35 7.5 35 25Q20 22 5 25Z" fill="var(--hat-a)" />
			<circle cx="13" cy="15" fill="var(--hat-c)" r="2.6" />
			<ellipse cx="24" cy="12.5" fill="var(--hat-c)" rx="3.4" ry="2" />
			<circle cx="29" cy="19" fill="var(--hat-c)" r="2" />
			<ellipse cx="18.5" cy="20" fill="var(--hat-c)" rx="2.8" ry="1.6" />
			<path
				d="M10 12C12 9.5 15 8.5 18 8.3"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.5"
			/>
			<path d="M3 25Q20 21 37 25L37 27.5Q20 23.8 3 27.5Z" fill="var(--hat-b)" />
		</>
	),
	fedora: (
		<>
			<path
				d="M10.5 22L11.8 11Q15 8 20 10.6Q25 8 28.2 11L29.5 22Z"
				fill="var(--hat-a)"
			/>
			<path
				d="M20 10.6L20 17"
				stroke={SHADE}
				strokeLinecap="round"
				strokeWidth="1.4"
			/>
			<rect fill="var(--hat-b)" height="3.8" width="19" x="10.5" y="18" />
			<path d="M26.5 18.5L28.5 18.5L28 21.3L26 21.3Z" fill="var(--hat-c)" />
			<path
				d="M2 23.5Q20 18 38 23.5Q37.2 27 32 25.8Q20 23 8 25.8Q2.8 27 2 23.5Z"
				fill="var(--hat-a)"
			/>
			<path d="M8 25.8Q20 23 32 25.8Q20 24.4 8 25.8Z" fill={SHADE} />
		</>
	),
	fez: (
		<>
			<path d="M12 25L14 7L26 7L28 25Z" fill="var(--hat-a)" />
			<path d="M14 7L16 7L14.4 25L12 25Z" fill={SHINE} />
			<ellipse cx="20" cy="7" fill="var(--hat-b)" rx="6" ry="1.6" />
			<path
				d="M20 7C24 7.5 27 10 28.2 14.5"
				fill="none"
				stroke="var(--hat-c)"
				strokeLinecap="round"
				strokeWidth="1.3"
			/>
			<path d="M27.2 14L30.4 21.5L26.6 21.8Z" fill="var(--hat-c)" />
			<path d="M12 22.5L28 22.5L28 25L12 25Z" fill={SHADE} />
		</>
	),
	"foil-hat": (
		<>
			<path
				d="M8 26L12 15.5L10 12L16 9.5L19 2L22.5 8.5L28.5 9.5L27.5 13.5L32 18.5L31.5 26Z"
				fill="var(--hat-a)"
			/>
			<path d="M16 9.5L19 2L20 12Z" fill={SHINE} />
			<path d="M10 12L16 9.5L20 12L12 15.5Z" fill="var(--hat-b)" />
			<path d="M22.5 8.5L28.5 9.5L27.5 13.5L20 12Z" fill={SHADE} />
			<path d="M27.5 13.5L32 18.5L31.5 26L24 19Z" fill="var(--hat-b)" />
			<path d="M12 15.5L20 12L24 19L15 22Z" fill={SHINE} />
			<path d="M8 26L15 22L24 19L31.5 26Z" fill={SHADE} />
		</>
	),
	"hard-hat": (
		<>
			<path d="M7 23C7 7.5 33 7.5 33 23Z" fill="var(--hat-a)" />
			<path d="M17.8 8.3L22.2 8.3L22.6 23L17.4 23Z" fill="var(--hat-c)" />
			<path
				d="M10.5 15C11.5 12 13.5 10.5 16 9.6"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<path
				d="M3 23L37 23Q38 26.5 34 26.5L6 26.5Q2 26.5 3 23Z"
				fill="var(--hat-a)"
			/>
			<path d="M5 25.2L35 25.2L34 26.5L6 26.5Z" fill={SHADE} />
		</>
	),
	"head-mirror": (
		<>
			<path
				d="M4.5 27Q20 14 35.5 27"
				fill="none"
				stroke="var(--hat-a)"
				strokeLinecap="round"
				strokeWidth="3.4"
			/>
			<circle cx="20" cy="14" fill="var(--hat-c)" r="7.2" />
			<circle cx="20" cy="14" fill="var(--hat-b)" r="6" />
			<path
				d="M16.4 11.6A4.4 4.4 0 0 1 20.2 9.6"
				fill="none"
				stroke="white"
				strokeLinecap="round"
				strokeOpacity="0.85"
				strokeWidth="1.4"
			/>
			<circle cx="20" cy="14" fill="var(--hat-c)" r="1.3" />
		</>
	),
	headphones: (
		<>
			<path
				d="M6.5 21C6.5 4 33.5 4 33.5 21"
				fill="none"
				stroke="var(--hat-a)"
				strokeLinecap="round"
				strokeWidth="3.2"
			/>
			<rect fill="var(--hat-b)" height="12" rx="3.5" width="8" x="2" y="16.5" />
			<rect
				fill="var(--hat-b)"
				height="12"
				rx="3.5"
				width="8"
				x="30"
				y="16.5"
			/>
			<rect
				fill="var(--hat-c)"
				height="8"
				rx="1.5"
				width="2.6"
				x="8.4"
				y="18.5"
			/>
			<rect
				fill="var(--hat-c)"
				height="8"
				rx="1.5"
				width="2.6"
				x="29"
				y="18.5"
			/>
			<path
				d="M3.6 19.5L3.6 23"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.4"
			/>
		</>
	),
	"horned-helm": (
		<>
			<path
				d="M9.5 15C3.5 13.5 1 8 2.8 1.8C4.8 7.2 8.5 9.2 12.5 9.8Z"
				fill="var(--hat-c)"
			/>
			<path
				d="M30.5 15C36.5 13.5 39 8 37.2 1.8C35.2 7.2 31.5 9.2 27.5 9.8Z"
				fill="var(--hat-c)"
			/>
			<path d="M8 24C8 8.5 32 8.5 32 24Z" fill="var(--hat-a)" />
			<path d="M18.3 8.5L21.7 8.5L22 24L18 24Z" fill="var(--hat-b)" />
			<path
				d="M11 16C12 13 14 11.2 16.5 10.5"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<rect fill="var(--hat-b)" height="4" rx="1" width="26" x="7" y="21.5" />
			<circle cx="11" cy="23.5" fill={SHADE} r="0.9" />
			<circle cx="20" cy="23.5" fill={SHADE} r="0.9" />
			<circle cx="29" cy="23.5" fill={SHADE} r="0.9" />
		</>
	),
	mortarboard: (
		<>
			<path d="M10 14.5L10 23Q20 27 30 23L30 14.5L20 18Z" fill="var(--hat-b)" />
			<path d="M1.5 12L20 5.5L38.5 12L20 18.5Z" fill="var(--hat-a)" />
			<path d="M20 5.5L38.5 12L20 7.5Z" fill={SHINE} />
			<path
				d="M20 12L33.5 13.5L33.5 21"
				fill="none"
				stroke="var(--hat-c)"
				strokeLinejoin="round"
				strokeWidth="1.1"
			/>
			<path d="M32.2 20.5L34.8 20.5L35.6 26L31.4 26Z" fill="var(--hat-c)" />
			<circle cx="20" cy="12" fill="var(--hat-c)" r="1.4" />
		</>
	),
	"pith-helmet": (
		<>
			<path d="M8.5 22C8.5 5.5 31.5 5.5 31.5 22Z" fill="var(--hat-a)" />
			<path
				d="M20 7L20 21.5M14 9Q12.5 15 13 21.5M26 9Q27.5 15 27 21.5"
				fill="none"
				stroke={SHADE}
				strokeWidth="0.9"
			/>
			<circle cx="20" cy="6.5" fill="var(--hat-b)" r="1.6" />
			<rect fill="var(--hat-b)" height="3" width="23" x="8.5" y="19" />
			<path
				d="M2 24Q20 18.5 38 24Q36.5 27.8 30 26.5Q20 24.4 10 26.5Q3.5 27.8 2 24Z"
				fill="var(--hat-a)"
			/>
			<path d="M10 26.5Q20 24.4 30 26.5Q20 25.3 10 26.5Z" fill={SHADE} />
		</>
	),
	propeller: (
		<>
			<path d="M7 26C7 10.5 33 10.5 33 26Z" fill="var(--hat-a)" />
			<path d="M20 13.3C14.5 13.3 11 18 10.5 26L20 26Z" fill="var(--hat-b)" />
			<path d="M20 13.3C25.5 13.3 29 18 29.5 26L20 26Z" fill="var(--hat-b)" />
			<path d="M20 13.3C17 13.3 15.6 18 15.4 26L20 26Z" fill="var(--hat-a)" />
			<path d="M20 13.3C23 13.3 24.4 18 24.6 26L20 26Z" fill="var(--hat-a)" />
			<rect fill="var(--hat-c)" height="7" width="1.4" x="19.3" y="6.5" />
			<g className="flair-part flair-prop">
				<ellipse cx="13.5" cy="6" fill="var(--hat-c)" rx="6.5" ry="1.7" />
				<ellipse cx="26.5" cy="6" fill="var(--hat-c)" rx="6.5" ry="1.7" />
			</g>
			<circle cx="20" cy="6" fill="var(--hat-b)" r="1.6" />
			<path d="M7 24.5L33 24.5L33 26L7 26Z" fill={SHADE} />
		</>
	),
	sombrero: (
		<>
			<path
				d="M0.5 23.2Q20 14 39.5 23.2Q38.5 27.8 20 27.2Q1.5 27.8 0.5 23.2Z"
				fill="var(--hat-a)"
			/>
			<path d="M13 21Q12.5 6 20 4.5Q27.5 6 27 21Z" fill="var(--hat-a)" />
			<path d="M13 21Q20 18.5 27 21Q20 20.2 13 21Z" fill={SHADE} />
			<rect fill="var(--hat-b)" height="3.4" width="13.6" x="13.2" y="16" />
			<path
				d="M13.6 17.7L15.3 16.3L17 17.7L18.7 16.3L20.4 17.7L22.1 16.3L23.8 17.7L25.5 16.3"
				fill="none"
				stroke="var(--hat-c)"
				strokeWidth="0.9"
			/>
			<path
				d="M3 23.6Q20 16.5 37 23.6"
				fill="none"
				stroke="var(--hat-b)"
				strokeDasharray="1.6 1.4"
				strokeWidth="1"
			/>
		</>
	),
	stockpot: (
		<>
			<path
				d="M8 14.5L3 13.5Q1.5 15.5 3 17.5L8 17.5"
				fill="none"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="2.2"
			/>
			<path
				d="M32 14.5L37 13.5Q38.5 15.5 37 17.5L32 17.5"
				fill="none"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="2.2"
			/>
			<path d="M7.5 24L8.5 11Q20 8.5 31.5 11L32.5 24Z" fill="var(--hat-a)" />
			<path d="M8.5 11Q20 8.5 31.5 11Q20 13 8.5 11Z" fill={SHADE} />
			<path d="M11.5 12.5L14 12.2L13.6 23L11 23Z" fill={SHINE} />
			<path
				d="M8.3 15.5Q20 14 31.7 15.5"
				fill="none"
				stroke={SHADE}
				strokeWidth="0.9"
			/>
			<rect fill="var(--hat-b)" height="4" rx="2" width="30" x="5" y="22.5" />
		</>
	),
	toque: (
		<>
			<g fill="var(--hat-a)" stroke="var(--hat-c)" strokeWidth="0.8">
				<circle cx="12" cy="12" r="6" />
				<circle cx="28" cy="12" r="6" />
				<circle cx="20" cy="9" r="7.5" />
				<rect height="12" rx="1" width="18" x="11" y="14" />
			</g>
			<path d="M11.4 13.5L28.6 13.5L28.6 15.5L11.4 15.5Z" fill="var(--hat-a)" />
			<path
				d="M15 16.5L15 24.5M20 16.5L20 24.5M25 16.5L25 24.5"
				stroke="var(--hat-c)"
				strokeLinecap="round"
				strokeWidth="0.8"
			/>
		</>
	),
	"top-hat": (
		<>
			<path d="M12 22L13 2.2L27 2.2L28 22Z" fill="var(--hat-a)" />
			<ellipse cx="20" cy="2.4" fill={SHINE} rx="7" ry="1" />
			<path d="M14.6 3L16.4 3L15.8 16.5L14 16.5Z" fill={SHINE} />
			<rect fill="var(--hat-b)" height="4" width="15.4" x="12.3" y="16.5" />
			<path
				d="M5 23.5Q20 20 35 23.5Q34 26.6 30 25.6Q20 23.6 10 25.6Q6 26.6 5 23.5Z"
				fill="var(--hat-a)"
			/>
			<path d="M10 25.6Q20 23.6 30 25.6Q20 24.6 10 25.6Z" fill={SHADE} />
		</>
	),
	tricorne: (
		<>
			<path d="M9 20C9 9.5 31 9.5 31 20Z" fill="var(--hat-a)" />
			<path
				d="M1.5 18.5Q5.5 8.5 14.5 12L12.5 21ZM38.5 18.5Q34.5 8.5 25.5 12L27.5 21Z"
				fill="var(--hat-a)"
			/>
			<path
				d="M1.5 18.5Q10 25 20 21.5Q30 25 38.5 18.5Q34 26.5 20 26.5Q6 26.5 1.5 18.5Z"
				fill="var(--hat-a)"
			/>
			<path
				d="M1.5 18.5Q10 25 20 21.5Q30 25 38.5 18.5M1.5 18.5Q5.5 8.5 14.5 12M38.5 18.5Q34.5 8.5 25.5 12"
				fill="none"
				stroke="var(--hat-b)"
				strokeLinecap="round"
				strokeWidth="1.3"
			/>
			<circle cx="20" cy="21.5" fill="var(--hat-c)" r="1.8" />
			<path d="M6 23Q20 28 34 23Q20 26.5 6 23Z" fill={SHADE} />
		</>
	),
	ushanka: (
		<>
			<path
				d="M4 14Q2 23 4.5 30Q8 31.5 11 29.5Q9.5 22 11 15Z"
				fill="var(--hat-b)"
			/>
			<path
				d="M36 14Q38 23 35.5 30Q32 31.5 29 29.5Q30.5 22 29 15Z"
				fill="var(--hat-b)"
			/>
			<path
				d="M5 19C4 9 11 3.5 20 3.5C29 3.5 36 9 35 19Z"
				fill="var(--hat-a)"
			/>
			<path
				d="M20 4L20 13"
				stroke={SHADE}
				strokeLinecap="round"
				strokeWidth="1"
			/>
			<path
				d="M10 9C12 6.5 15 5.3 18 5"
				fill="none"
				stroke={SHINE}
				strokeLinecap="round"
				strokeWidth="1.5"
			/>
			<path
				d="M5 15Q4.5 12.5 8 12Q20 10 32 12Q35.5 12.5 35 15L35 22Q35 24.5 31.5 24Q20 22 8.5 24Q5 24.5 5 22Z"
				fill="var(--hat-c)"
			/>
			<path
				d="M8 15.5Q20 13 32 15.5M8 19.5Q20 17 32 19.5"
				fill="none"
				stroke={SHADE}
				strokeDasharray="1.2 1.8"
				strokeLinecap="round"
				strokeWidth="1"
			/>
			<path d="M8.5 24Q20 22 31.5 24Q20 23.4 8.5 24Z" fill={SHADE} />
		</>
	),
	witch: (
		<>
			<path
				d="M9 25Q13 17 15.5 11Q18 4 10 1.5Q22 1 23.5 9Q25 17 31 25Z"
				fill="var(--hat-a)"
			/>
			<path d="M11.4 21.6L28.6 21.6L30 23.5L10 23.5Z" fill="var(--hat-b)" />
			<rect
				fill="none"
				height="3.4"
				stroke="var(--hat-c)"
				strokeWidth="1.1"
				width="4"
				x="18"
				y="20.9"
			/>
			<path
				d="M2.5 25.5Q20 21 37.5 25.5Q20 29.8 2.5 25.5Z"
				fill="var(--hat-a)"
			/>
			<path d="M8 26.4Q20 24.6 32 26.4Q20 28.2 8 26.4Z" fill={SHADE} />
		</>
	),
	wizard: (
		<>
			<path
				d="M8 26Q13.5 16 16.5 9.5Q19 4 27 1.5Q22.5 6 23 12Q24.5 19 32 26Z"
				fill="var(--hat-a)"
			/>
			<path
				className="flair-part flair-twinkle"
				d="M17 15.5L17.8 17.4L19.8 17.6L18.3 18.9L18.8 20.9L17 19.8L15.2 20.9L15.7 18.9L14.2 17.6L16.2 17.4Z"
				fill="var(--hat-c)"
			/>
			<circle
				className="flair-part flair-twinkle"
				cx="21.5"
				cy="9.5"
				fill="var(--hat-c)"
				r="1"
			/>
			<circle cx="23.5" cy="20" fill="var(--hat-c)" r="0.9" />
			<path d="M3 26Q20 20.8 37 26Q20 30.2 3 26Z" fill="var(--hat-b)" />
		</>
	),
};
