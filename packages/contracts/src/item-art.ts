// How an item's picture is drawn from the item's own data, for the item types
// that share one generic picture on the old site: name tags, titles, name and
// chat dyes, battle calls, death and medic cries, songs. One rule for the
// website (generated-art.tsx) and the phone app (components/item-art.tsx), so
// both show the same picture (#2245).
//
// Pure data and functions: web, native and the server import this file.
import { isBuildingTitleItemType } from "./building-titles";
import {
	CHEMISTRY_RARITIES,
	type ChemistryRarity,
	chemistrySetName,
} from "./chemistry-rules";
import { tagPaint } from "./name-tags";
import { NAMED_ITEM_ART } from "./named-item-art";
import { isPetTitleItemType } from "./pets/title-item";
import { isTitleItemType } from "./player-titles";
import { fitTagText } from "./tag-fit";
import { parseTitleGradient, type TitleGradient } from "./title-gradient-spec";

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

/** The rendered prop of each kind: `/art/drawn/<prop>.webp` and its layers. */
export const ITEM_PROPS = {
	"chat-dye": "bubble",
	music: "record",
	"name-dye": "cans",
	sound: "horn",
	tag: "tag",
} as const satisfies Record<GeneratedArtKind, string>;

/** "/assets/images/…", "assets/images/…" and "images/…" all match. */
const LEADING = /^\/*(?:assets\/)?/;
const WORD_SPLIT = /[\s\-–:]+/;
const HAS_LETTER = /[a-z0-9]/i;

/** The drawn kind for a legacy image path, or null when it has its own art. */
export function generatedArtKind(
	image: string | null | undefined
): GeneratedArtKind | null {
	if (!image) {
		return null;
	}
	return GENERIC_ART[image.replace(LEADING, "")] ?? null;
}

/**
 * The drawn kind of an item. A title is a tag with its words in its colour
 * (#1171), also before the server has given an old title item its name tag
 * picture; a building title (#1346) and a pet title (#1949) too.
 */
export const itemArtKind = (item: {
	image: string | null | undefined;
	type?: string | null;
}): GeneratedArtKind | null =>
	isTitleItemType(item.type) ||
	isBuildingTitleItemType(item.type) ||
	isPetTitleItemType(item.type)
		? "tag"
		: generatedArtKind(item.image);

/* --------------------------------- colours -------------------------------- */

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

const HEX = /^#?([0-9a-f]{6})$/i;
const RGB = /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/i;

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
export function channels(hex: string): [number, number, number] {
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

/** The ink that reads on `fills`, by their average lightness. */
export const inkOn = (...fills: string[]): string =>
	fills.reduce((sum, fill) => sum + lightness(fill), 0) / fills.length > 0.56
		? INK
		: PAPER;

/** The colour an item without one gets from its name: always the same. */
function pick(name: string, offset = 0): string {
	return PALETTE[(hash(name) + offset) % PALETTE.length] ?? PALETTE[0] ?? INK;
}

/** The colours of a tag that has two or more, else undefined. */
function tagFade(color: string | null | undefined): string[] | undefined {
	const colours = (color ?? "").split(",").flatMap((part) => {
		const hex = parseHex(part);
		return hex ? [hex] : [];
	});
	return colours.length > 1 ? [...new Set(colours)] : undefined;
}

/** What each paint layer of a drawn prop is painted with. */
export interface ItemPaintwork {
	/** The colours of a tag whose words change colour (#1534), left to right. */
	fade?: string[];
	/** The main paint; of a gradient, its first stop. */
	fill: string;
	/** A gradient paint on a tag (#1357). */
	gradient: TitleGradient | null;
	/** The second can of a name dye. */
	second?: string;
}

/**
 * The paint of a drawn item. `color` is one hex, or two comma separated for a
 * name dye (legacy item_function). A tag also takes a gradient spec (#1357),
 * or every colour of its words, comma separated (`tagPaint`, #1534). Without
 * a colour of its own a tag takes `qualityColor`, everything else a colour
 * from its name.
 */
export function itemPaintwork({
	color,
	kind,
	name,
	qualityColor,
}: {
	color?: string | null;
	kind: GeneratedArtKind;
	name: string;
	qualityColor?: string | null;
}): ItemPaintwork {
	const gradient = kind === "tag" ? parseTitleGradient(color) : null;
	const [firstHex, secondHex] = (color ?? "").split(",");
	const own = gradient ? `#${gradient.stops[0]}` : parseHex(firstHex);
	const quality = kind === "tag" ? parseHex(qualityColor ?? undefined) : null;
	const fill = own ?? quality ?? pick(name);
	return {
		fade: kind === "tag" && !gradient ? tagFade(color) : undefined,
		fill,
		gradient,
		second:
			kind === "name-dye"
				? (parseHex(secondHex) ?? (own ? fill : pick(name, 3)))
				: undefined,
	};
}

/** Drawn art whose colour is the item's function. */
const COLOURED_ART = new Set<GeneratedArtKind>(["chat-dye", "name-dye", "tag"]);

/** An item of any API answer, with what its drawn picture needs. */
export interface DrawableItem {
	/** `name` with its colour codes, when it has any (#1534). */
	colouredName?: string;
	/** `function` of the items whose function is public, as lists send it. */
	effect?: string | null;
	function?: string | null;
	image: string | null;
	name: string;
	/** The paint on the copy (#1357). */
	paint?: { spec: string } | null;
	type?: string | null;
}

/** The `color` of `itemPaintwork` for an item, or null without its own. */
export function itemArtColour(
	item: DrawableItem,
	kind: GeneratedArtKind
): string | null {
	if (!COLOURED_ART.has(kind)) {
		return null;
	}
	const fn = item.function ?? item.effect;
	return (
		item.paint?.spec ??
		tagPaint({
			colouredName: item.colouredName,
			function: fn,
			name: item.name,
			type: item.type ?? undefined,
		}) ??
		fn ??
		null
	);
}

/* ---------------------------------- words --------------------------------- */

/** "Name Tag: ", also behind a rarity and a kind: "Legendary Limited Name Tag: ". */
const TAG_PREFIX = /^(?:\S+ ){0,3}Name Tag: /;

/**
 * The rarity and the item a Chemistry Set makes, read from the set's name
 * ("Holy Chemistry Set: Trail: One Piece"); null for every other item. A set
 * has the picture of that item, so what draws it needs both.
 */
export function chemistrySetOf(
	name: string
): { rarity: ChemistryRarity; target: string } | null {
	for (const rarity of CHEMISTRY_RARITIES) {
		const prefix = chemistrySetName(rarity, "");
		if (name.startsWith(prefix)) {
			return { rarity, target: name.slice(prefix.length) };
		}
	}
	return null;
}

/**
 * "Name Tag: Esquire" → "Esquire"; "REM: a-ha - Take On Me" → "a-ha - Take On
 * Me". The set that makes an item says the same words as the item.
 */
export function bareName(name: string): string {
	const own = chemistrySetOf(name)?.target ?? name;
	if (TAG_PREFIX.test(own)) {
		return own.replace(TAG_PREFIX, "");
	}
	const colon = own.indexOf(": ");
	return colon > 0 && colon < 22 ? own.slice(colon + 2) : own;
}

/** Where the blank face of the tag render sits, in the 128 unit frame. */
export const TAG_FACE = { angle: -4.8, width: 70, x: 79, y: 74 } as const;

/** The words printed on a tag: each line with its place in the frame. */
export function tagWords(name: string): {
	lines: { text: string; y: number }[];
	size: number;
} {
	// Shrunk to fit the face, then cut with "…" (tag-fit.ts, #1305).
	const { lines, size } = fitTagText(bareName(name), TAG_FACE.width);
	const first =
		lines.length > 1 ? TAG_FACE.y - size * 0.18 : TAG_FACE.y + size * 0.36;
	return {
		lines: lines.map((text, index) => ({
			text,
			y: first + index * size * 1.05,
		})),
		size,
	};
}

/** Where a record's initials stand: on its label, above the spindle hole. */
export const RECORD_LABEL = { size: 15, x: 64, y: 53.5 } as const;

/** The initials on a song's record: "a-ha - Take On Me" → "AH". */
export const songInitials = (name: string): string =>
	bareName(name)
		.split(WORD_SPLIT)
		.filter((word) => HAS_LETTER.test(word))
		.slice(0, 2)
		.map((word) => word[0]?.toUpperCase())
		.join("") || "♪";

/* ------------------------------- painted art ------------------------------ */

const ITEM_ART_BY_IMAGE: Record<string, string> = {
	"images/items/credits.png": "/art/currency/credits.webp",
	// Juggernaut Disc (titan#946), redrawn in apps/web/scripts/item-art.
	"images/items/consumables/juggernaut.png": "/art/items/juggernaut-disc.webp",
	"images/items/credits_large.png": "/art/currency/credits.webp",
	"images/items/credits_medium.png": "/art/currency/credits.webp",
	"images/items/gems.png": "/art/currency/gems.webp",
	"images/items/purpleorb.png": "/art/currency/battlepass-xp.webp",
	"images/items/xp2.png": "/art/currency/xp.webp",
};

/**
 * The default picture, and the old site's "?" for an item with no picture. The
 * server resolves an empty picture to the first before sending the item (itemImageUrl), so it counts
 * as no picture here: the painted art by name still applies (#1041).
 */
const NO_PICTURE = new Set([
	"art/items/no-picture.webp",
	"images/items/unknown.gif",
	"images/items/unknown.png",
]);

/** A painted replacement for an item's legacy picture, when there is one. */
export function paintedArt(
	image: string | null | undefined,
	name: string | null | undefined
): string | null {
	const path = image ? image.replace(LEADING, "") : "";
	const byImage = path ? ITEM_ART_BY_IMAGE[path] : null;
	if (byImage) {
		return byImage;
	}
	if ((!path || NO_PICTURE.has(path)) && name) {
		const named = NAMED_ITEM_ART[name];
		return named ? `/${named}` : null;
	}
	return null;
}
