// The pictures of the text items (#1497): each type is its own drawn object
// (public/art/drawn, rendered by scripts/item-art) with the item's words on
// its dark face, in the item's colour. A Gravestone Message has one stone per
// rarity, a Join Location is on the Join Message's board and a Voice Line
// Message in the Chat Bubble. The words are placed here, so a new text item
// needs no new art.
//
// `matrix` puts the origin in the middle of a prop's face and follows its
// tilt; `width` and `height` are the room for the words. All are in the 128
// unit frame and come from the scene's own camera, so a scene that changes
// its shape needs new numbers.
import { HeartText } from "@/components/social/heart-text";

import { fitBlock, LINE } from "./block-fit";
import { Frame } from "./generated-art";

const FONT = "var(--font-mona-sans), ui-sans-serif, system-ui";
/** The dark face, and the colour of a blank item's "Your text" on it. */
const FACE = "#2b2723";
const BLANK = "#b9ad9b";
const SHADE = "#120e0b";
/** Mona Sans prints this much narrower than fitBlock's estimate. */
const NARROW = 1.08;
/** Contrast of the words with the face (WCAG AA for text). */
const MIN_CONTRAST = 4.5;

interface TextProp {
	/** Largest font size. */
	cap: number;
	height: number;
	matrix: string;
	/** public/art/drawn/<name>.webp */
	name: string;
	width: number;
}

const STONES: Record<string, TextProp> = {
	common: {
		cap: 18,
		height: 57.4,
		matrix: "1 0.031 -0.019 1 63.1 62.1",
		name: "gravestone-common",
		width: 73.9,
	},
	epic: {
		cap: 18,
		height: 54.2,
		matrix: "0.999 0.033 -0.019 1 63.1 65.3",
		name: "gravestone-epic",
		width: 69.8,
	},
	legendary: {
		cap: 18,
		height: 49.1,
		matrix: "0.999 0.037 -0.019 1 63.1 70.3",
		name: "gravestone-legendary",
		width: 63.3,
	},
	rare: {
		cap: 18,
		height: 52.6,
		matrix: "0.999 0.035 -0.019 1 63.2 67.2",
		name: "gravestone-rare",
		width: 67.8,
	},
	uncommon: {
		cap: 18,
		height: 57.7,
		matrix: "1 0.031 -0.019 1 63.1 61.5",
		name: "gravestone-uncommon",
		width: 74.3,
	},
};

/** The board of a joining player: what they say, or where they come from. */
const JOIN_BOARD: TextProp = {
	cap: 18,
	height: 41.8,
	matrix: "1 0.011 -0.02 1 64 63.2",
	name: "join-message",
	width: 84,
};

/** What a player says: over their head, or with a voice command. */
const BUBBLE: TextProp = {
	cap: 24,
	height: 49.7,
	matrix: "1 -0.02 0.02 1 63 52.1",
	name: "chat-bubble",
	width: 94.7,
};

/** By item type (ITEM_EFFECTS); the stones are STONES. */
const PROPS: Record<string, TextProp> = {
	"Chat Bubble": BUBBLE,
	"Dead Tag": {
		cap: 18,
		height: 21.6,
		matrix: "0.976 -0.219 0.267 0.964 74.9 56.9",
		name: "dead-tag",
		width: 60.7,
	},
	"Death Card": {
		cap: 18,
		height: 49.6,
		matrix: "0.998 -0.057 0.059 0.998 62.6 80.2",
		name: "death-card",
		width: 83.7,
	},
	"Hud Title": {
		cap: 20,
		height: 33.8,
		matrix: "1 -0.002 0.03 1 62.8 82.4",
		name: "hud-title",
		width: 91,
	},
	"Join Location": JOIN_BOARD,
	"Join Message": JOIN_BOARD,
	"Join Team Message": {
		cap: 18,
		height: 39.2,
		matrix: "1 -0.024 0.029 1 64.4 61.2",
		name: "team-message",
		width: 70.8,
	},
	"Leave Message": {
		cap: 18,
		height: 42.1,
		matrix: "1 0.003 -0.031 1 67.1 74.3",
		name: "leave-message",
		width: 81.9,
	},
	"Prefix Divider": {
		cap: 44,
		height: 48.5,
		matrix: "0.993 0.121 0.052 0.999 52.7 72.4",
		name: "divider",
		width: 70.1,
	},
	"Spectator Tag": {
		cap: 20,
		height: 35.5,
		matrix: "1 0.007 0.023 1 51.3 77.1",
		name: "spectator-tag",
		width: 62.7,
	},
	"Voice Line Message": BUBBLE,
};

/** The prop of an item type; a stone by its rarity, Mythic and Iconic as Legendary. */
export function textPropOf(
	type: string,
	quality: string | null | undefined
): TextProp | null {
	if (type !== "Gravestone Message") {
		return PROPS[type] ?? null;
	}
	const rarity = quality?.trim().toLowerCase() ?? "";
	const asLegendary = rarity === "mythic" || rarity === "iconic";
	return (
		(asLegendary ? STONES.legendary : STONES[rarity]) ?? STONES.common ?? null
	);
}

const rgb = (hex: string): number[] =>
	[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** Relative luminance of a colour (WCAG). */
function luminance(channels: number[]): number {
	const [r = 0, g = 0, b = 0] = channels.map((value) => {
		const c = value / 255;
		return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const FACE_LUMINANCE = luminance(rgb(FACE));

/** The item's colour, mixed with white until it reads on the dark face. */
export function readable(hex: string): string {
	const channels = rgb(hex);
	let mixed = channels;
	for (let white = 0; white <= 1; white += 0.05) {
		mixed = channels.map((c) => Math.round(c + (255 - c) * white));
		if ((luminance(mixed) + 0.05) / (FACE_LUMINANCE + 0.05) >= MIN_CONTRAST) {
			break;
		}
	}
	return `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** A prop with `text` on its face, or "Your text" for a blank item. */
export function TextPropArt({
	color,
	label,
	prop,
	text,
}: {
	color: string;
	label: string;
	prop: TextProp;
	/** "" for a blank item: its owner writes the text. */
	text: string;
}) {
	const { lines, size } = fitBlock(
		text || "Your text",
		prop.width * NARROW,
		prop.height,
		prop.cap
	);
	const first = (-lines.length * LINE * size) / 2 + size * 0.9;
	return (
		<Frame label={label}>
			<image height="128" href={`/art/drawn/${prop.name}.webp`} width="128" />
			<text
				fill={text ? readable(color) : BLANK}
				fontFamily={FONT}
				fontSize={size}
				fontStretch="88%"
				fontStyle={text ? undefined : "italic"}
				fontWeight="800"
				paintOrder="stroke"
				stroke={SHADE}
				strokeLinejoin="round"
				strokeWidth={size * 0.14}
				textAnchor="middle"
				transform={`matrix(${prop.matrix})`}
			>
				{lines.map((line, index) => (
					<tspan
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed lines of one text, never reordered
						key={`${index}-${line}`}
						x="0"
						y={first + index * size * LINE}
					>
						<HeartText as="tspan">{line}</HeartText>
					</tspan>
				))}
			</text>
		</Frame>
	);
}
