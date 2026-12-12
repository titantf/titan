import type { ReactNode } from "react";
import { useId } from "react";

/**
 * Item art built from the item's own data, for the item types that share one
 * generic picture on the old site: thousands of name tags (titles), name and
 * chat dyes, battle calls, death and medic cries, REM songs and dispenser
 * themes. One picture per item would cost an image model run each, so these
 * work the way TF2's own paint cans do: one rendered prop per type
 * (public/art/drawn), with its paintable part kept as a separate grey layer
 * that is tinted here with the item's colour. Titles also get their words on
 * the tag, and songs their initials on the record label.
 *
 * The props are rendered in TF2's backpack icon style: soft lit, matte, no
 * outlines. Colours come from the item (`color`: one hex, or two for a name
 * dye, from the legacy `item_function`), else from its quality, else from a
 * stable hash of its name so the same item always looks the same.
 */
export type GeneratedArtKind =
	| "chat-dye"
	| "music"
	| "name-dye"
	| "sound"
	| "tag";

/** The legacy generic pictures, and what each one is drawn as. */
const GENERIC_ART: Record<string, GeneratedArtKind> = {
	"images/items/battle_cry.png": "sound",
	"images/items/chat_paint.png": "chat-dye",
	"images/items/death_sound.png": "sound",
	"images/items/dispenser_music.png": "music",
	"images/items/dispenser_music_2.png": "music",
	"images/items/medic_call.png": "sound",
	"images/items/name_paint.png": "name-dye",
	"images/items/name_tag.png": "tag",
	"images/items/rem.png": "music",
};

/** "/assets/images/…", "assets/images/…" and "images/…" all match. */
const LEADING = /^\/*(?:assets\/)?/u;
const WORD_SPLIT = /[\s\-–:]+/u;
const HAS_LETTER = /[a-z0-9]/iu;

/** The drawn kind for a legacy image path, or null when it has its own art. */
export function generatedArtKind(
	image: string | null | undefined
): GeneratedArtKind | null {
	if (!image) {
		return null;
	}
	return GENERIC_ART[image.replace(LEADING, "")] ?? null;
}

const INK = "#2a241e";
const PAPER = "#fbf6ea";
/** TF2's own paint colours, for items that carry no colour of their own. */
const PALETTE = [
	"#b8383b",
	"#5885a2",
	"#e7b53b",
	"#729e42",
	"#cf7336",
	"#7d4071",
	"#2f9e8f",
	"#c0566e",
];

function hash(text: string): number {
	let h = 7;
	for (const char of text) {
		h = (h * 31 + (char.codePointAt(0) ?? 0)) % 2_147_483_647;
	}
	return h;
}

const HEX = /^#?(?<hex>[0-9a-f]{6})$/iu;
const RGB =
	/^[Rr][Gg][Bb]\(\s*(?<red>\d+)[\s,]+(?<green>\d+)[\s,]+(?<blue>\d+)\s*\)$/u;

/** "#aabbcc", "aabbcc" or "rgb(r g b)" to "#aabbcc"; anything else to null. */
function parseHex(value: string | undefined): string | null {
	const text = value?.trim() ?? "";
	const hex = text.match(HEX);
	if (hex) {
		return `#${hex[1]}`;
	}
	const rgb = text.match(RGB);
	if (!rgb) {
		return null;
	}
	return `#${rgb
		.slice(1, 4)
		.map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0"))
		.join("")}`;
}

/** The three channels of a #rrggbb colour, each 0..1. */
function channels(hex: string): [number, number, number] {
	return [
		Number.parseInt(hex.slice(1, 3), 16) / 255,
		Number.parseInt(hex.slice(3, 5), 16) / 255,
		Number.parseInt(hex.slice(5, 7), 16) / 255,
	];
}

/** Perceived lightness 0..1 of a #rrggbb colour. */
function lightness(hex: string): number {
	const [r, g, b] = channels(hex);
	return 0.299 * r + 0.587 * g + 0.114 * b;
}

const inkOn = (fill: string) => (lightness(fill) > 0.56 ? INK : PAPER);

/** "Name Tag: Esquire" → "Esquire"; "REM: a-ha - Take On Me" → "a-ha - Take On Me". */
function bareName(name: string): string {
	const colon = name.indexOf(": ");
	return colon > 0 && colon < 22 ? name.slice(colon + 2) : name;
}

function pick(name: string, offset = 0): string {
	return PALETTE[(hash(name) + offset) % PALETTE.length] ?? PALETTE[0] ?? INK;
}

const ART = "/art/drawn";

/**
 * One rendered prop: its picture, then each grey paint layer multiplied by a
 * colour. Layer "a" is the prop's main paint, "b" the second one (the second
 * can of a name dye).
 */
function Prop({
	name,
	paints,
}: {
	name: string;
	paints: Partial<Record<"a" | "b", string>>;
}) {
	const id = useId();
	const layers = (["a", "b"] as const).flatMap((layer) => {
		const paint = paints[layer];
		return paint ? [{ layer, paint }] : [];
	});
	return (
		<>
			<defs>
				{layers.map(({ layer, paint }) => {
					const [r, g, b] = channels(paint);
					return (
						<filter
							colorInterpolationFilters="sRGB"
							height="1"
							id={`${id}${layer}`}
							key={layer}
							width="1"
							x="0"
							y="0"
						>
							<feColorMatrix
								type="matrix"
								values={`${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`}
							/>
						</filter>
					);
				})}
			</defs>
			<image height="128" href={`${ART}/${name}.webp`} width="128" />
			{layers.map(({ layer }) => (
				<image
					filter={`url(#${id}${layer})`}
					height="128"
					href={`${ART}/${name}-${layer}.webp`}
					key={layer}
					width="128"
				/>
			))}
		</>
	);
}

function Frame({ label, children }: { label: string; children: ReactNode }) {
	return (
		<svg
			aria-label={label}
			className="size-full"
			role="img"
			viewBox="0 0 128 128"
			xmlns="http://www.w3.org/2000/svg"
		>
			{children}
		</svg>
	);
}

/** Splits a title into one or two lines that fit the tag. */
function tagLines(text: string): string[] {
	if (text.length <= 11) {
		return [text];
	}
	const words = text.split(" ");
	if (words.length === 1) {
		return [text.length > 18 ? `${text.slice(0, 17)}…` : text];
	}
	let best: [string, string] = [text, ""];
	let bestWidth = Number.POSITIVE_INFINITY;
	for (let i = 1; i < words.length; i += 1) {
		const a = words.slice(0, i).join(" ");
		const b = words.slice(i).join(" ");
		const width = Math.max(a.length, b.length);
		if (width < bestWidth) {
			best = [a, b];
			bestWidth = width;
		}
	}
	return best.map((line) =>
		line.length > 18 ? `${line.slice(0, 17)}…` : line
	);
}

/** Where the blank face of the tag render sits, in the 128 unit frame. */
const TAG_FACE = { angle: -4.8, width: 70, x: 79, y: 74 };

function Tag({ name, fill }: { name: string; fill: string }) {
	const lines = tagLines(bareName(name));
	const longest = Math.max(...lines.map((line) => line.length), 1);
	// A narrow heavy letter is about half an em wide.
	const size = Math.max(
		6.5,
		Math.min(lines.length > 1 ? 15 : 20, TAG_FACE.width / (longest * 0.5))
	);
	return (
		<>
			<Prop name="tag" paints={{ a: fill }} />
			{/* The title, printed on the tag and following its tilt. */}
			<text
				fill={inkOn(fill)}
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize={size}
				fontStretch="88%"
				fontWeight="800"
				opacity="0.92"
				textAnchor="middle"
				transform={`rotate(${TAG_FACE.angle} ${TAG_FACE.x} ${TAG_FACE.y})`}
				x={TAG_FACE.x}
				y={
					lines.length > 1 ? TAG_FACE.y - size * 0.18 : TAG_FACE.y + size * 0.36
				}
			>
				{lines.map((line, index) => (
					<tspan dy={index === 0 ? 0 : size * 1.05} key={line} x={TAG_FACE.x}>
						{line}
					</tspan>
				))}
			</text>
		</>
	);
}

/** The centre of the record's paper label, in the 128 unit frame. */
const LABEL = { x: 64, y: 60.5 };

function Music({ name, fill }: { name: string; fill: string }) {
	const initials =
		bareName(name)
			.split(WORD_SPLIT)
			.filter((word) => HAS_LETTER.test(word))
			.slice(0, 2)
			.map((word) => word[0]?.toUpperCase())
			.join("") || "♪";
	return (
		<>
			<Prop name="record" paints={{ a: fill }} />
			{/* The song's initials, above the spindle hole. */}
			<text
				fill={inkOn(fill)}
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize="15"
				fontStretch="88%"
				fontWeight="800"
				opacity="0.92"
				textAnchor="middle"
				x={LABEL.x}
				y={LABEL.y - 7}
			>
				{initials}
			</text>
		</>
	);
}

export function GeneratedItemArt({
	kind,
	name,
	color,
	qualityColor,
}: {
	kind: GeneratedArtKind;
	name: string;
	/** One hex, or two comma separated for a name dye (legacy item_function). */
	color?: string | null;
	/** The item's quality colour, used when it carries no colour of its own. */
	qualityColor?: string | null;
}) {
	const [firstHex, secondHex] = (color ?? "").split(",");
	const own = parseHex(firstHex);
	const fallback = parseHex(qualityColor ?? undefined) ?? pick(name);
	const fill = own ?? (kind === "tag" ? fallback : pick(name));
	switch (kind) {
		case "tag":
			return (
				<Frame label={name}>
					<Tag fill={fill} name={name} />
				</Frame>
			);
		case "name-dye":
			// Two cans, like TF2's team paints: one per colour of the dye.
			return (
				<Frame label={name}>
					<Prop
						name="cans"
						paints={{
							a: fill,
							b: parseHex(secondHex) ?? (own ? fill : pick(name, 3)),
						}}
					/>
				</Frame>
			);
		case "chat-dye":
			return (
				<Frame label={name}>
					<Prop name="bubble" paints={{ a: fill }} />
				</Frame>
			);
		case "sound":
			return (
				<Frame label={name}>
					<Prop name="horn" paints={{ a: fill }} />
				</Frame>
			);
		default:
			return (
				<Frame label={name}>
					<Music fill={fill} name={name} />
				</Frame>
			);
	}
}

/** New painted art for items that had none (or a stand-in) on the old site. */
const ITEM_ART_BY_NAME: Record<string, string> = {
	"Bank Note": "/art/items/bank-note.webp",
	"Emote Spray": "/art/items/emote-spray.webp",
	"Kick Yourself": "/art/items/kick-yourself.webp",
	"Slender Special Round Disc": "/art/items/slender-disc.webp",
};

const ITEM_ART_BY_IMAGE: Record<string, string> = {
	"images/items/credits.png": "/art/currency/credits.webp",
	"images/items/credits_large.png": "/art/currency/credits.webp",
	"images/items/credits_medium.png": "/art/currency/credits.webp",
	"images/items/gems.png": "/art/currency/gems.webp",
	"images/items/purpleorb.png": "/art/currency/battlepass-xp.webp",
	"images/items/xp2.png": "/art/currency/xp.webp",
};

/** A painted replacement for an item's legacy picture, when there is one. */
export function paintedArt(
	image: string | null | undefined,
	name: string | null | undefined
): string | null {
	const byImage = image ? ITEM_ART_BY_IMAGE[image.replace(LEADING, "")] : null;
	if (byImage) {
		return byImage;
	}
	if (!image && name) {
		return ITEM_ART_BY_NAME[name] ?? null;
	}
	return null;
}
