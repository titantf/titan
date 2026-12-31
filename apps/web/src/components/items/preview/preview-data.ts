// What the item preview (the TF2 style hover card) shows, worked out from the
// item's own data. Pure: no React, so the lines are tested on their own.
// Every line comes from a field of the item; nothing is made up. When a
// field is missing the line is left out.

import type { BountyHead } from "@hype/contracts/bounty-head";
import { shownName } from "@hype/contracts/colour-codes";
import { PRESENT_TYPE } from "@hype/contracts/gift-wrap";
import type { ItemGiftView } from "@hype/contracts/item-origin";
import { type ItemPaint, paintLine } from "@hype/contracts/item-paint";
import type { ItemLevelRange } from "@hype/contracts/item-schema";
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { type ItemStylesView, styledName } from "@hype/contracts/item-styles";
import { quoted, realNameLine } from "@hype/contracts/item-tags";
import {
	normalizeQuality,
	qualityColor,
	qualityHex,
} from "@hype/contracts/items";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { petLines } from "@hype/contracts/pets/words";
import { shinyName } from "@hype/contracts/shiny";
import {
	type StrangeView,
	strangeLine,
	strangePrefix,
} from "@hype/contracts/strange";
import { type TitleSizeView, titleSizeLine } from "@hype/contracts/title-size";
import {
	type UnusualEffectView,
	unusualLine,
	unusualName,
} from "@hype/contracts/unusual-effects";
import type { WeaponWear } from "@hype/contracts/weapon-wear";
import type { ReactNode } from "react";

import { headLines } from "@/components/bounty-heads/head-text";
import type { WornFigure } from "@/components/tf2/worn-figure";
import { itemDescriptionText } from "@/lib/item-description";
import { readablePair } from "@/lib/name-color";

import { opensInText } from "../../inventory/capsule-time";
import {
	canLookOf,
	isCustomCan,
	paintBackground,
} from "../../paint/paint-look";
import { giftLine } from "../gift-line";
import { itemKindLabel } from "../item-type-info";
import { tagColours } from "./tag-colours";
import { type Tf2Look, type Tf2Paint, tf2Lines } from "./tf2-lines";

/** A site item (or a TF2 item from the TF2 builder) as the preview reads it. */
export interface PreviewItem {
	/** The legacy colour of drawn titles and dyes (ItemImg `color`). */
	color?: string | null;
	/** `name` with its colour codes, when it has any (#1534). */
	colouredName?: string;
	/** Inventory id of the viewer's own copy: what "Add to book" uses (#1619). */
	copyId?: string | null;
	/** Copies held, when the place showing it knows. */
	count?: number | null;
	/** The name its owner gave this copy (#1358): its title, in quotes. */
	customName?: string | null;
	/** The line its owner wrote on this copy (#1358). */
	customText?: string | null;
	description?: string | null;
	/** Something the place adds under the item (a price, a count). */
	extra?: ReactNode;
	/** Item function: colours, text, the sound file name. */
	function?: string | null;
	/** How this copy was given (#1053): a gift, a giveaway prize, a staff grant. */
	gift?: ItemGiftView | null;
	/** Whose head a Bounty Head copy is (#52). */
	head?: BountyHead | null;
	image?: string | null;
	/** A present you wrapped yourself: the item inside (#1778). */
	inside?: ShownItem | null;
	/**
	 * Item definition id. When the place showing the item has only some of
	 * its fields, the rest is read from GET /api/inventory/catalog/:id.
	 */
	itemId?: string | null;
	level?: number | null;
	/** What a new copy may get. Unset: read from the catalog; null: none. */
	levelRange?: ItemLevelRange | null;
	limited?: boolean | null;
	name: string;
	/** When a Time Capsule can be opened (#935). */
	opensAt?: string | null;
	/** A painted name tag or title copy (#1357): "Paint Color: ..." line. */
	paint?: ItemPaint | null;
	/** What makes a pet this one pet (#1608). */
	pet?: PetCopyView | null;
	quality?: string | null;
	/** Serial of this copy, when the place shows one: links to its history. */
	serial?: number | null;
	/** A Shiny copy (#313): the light and the star, "Shiny" before the name. */
	shiny?: boolean;
	/** The kills of a Strange copy (#316): its rank before the name, and a line. */
	strange?: StrangeView | null;
	/** How its owner styled this copy (#1678): its level, still colours. */
	styles?: ItemStylesView | null;
	/** A TF2 item from the TF2 builder (no site quality, level or function). */
	tf2?: Tf2PreviewItem | null;
	/** A resized title copy (#1676): "Title Size: 125%" line and its preview. */
	titleSize?: TitleSizeView | null;
	type?: string | null;
	typeExplanation?: string | null;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
	/** Durability left of a weapon kept in MvM (#1599). */
	wear?: WeaponWear | null;
}

/**
 * An item as a place hands it to its picture: the id must be there, so the
 * card can read the rest and link to the item (#1621). Null only where there
 * is no catalog item behind the picture.
 */
export type ShownItem = PreviewItem & { itemId: string | null };

export interface Tf2PreviewItem {
	/** The colour of its TF2 quality; the yellow of a Unique when left out. */
	color?: string;
	/** Its class with it on, for Inspect (#2037); unset when the 3D merc can't
	 * show this copy as it is. */
	figure?: WornFigure;
	/** Backpack icon, as the catalog names it, or its full address. */
	icon: string;
	/** What it has on it: effect, killstreak, spells and the rest (#1909). */
	look?: Tf2Look;
	paint?: Tf2Paint | null;
	/** "Primary", "Melee", "Cosmetic" (the slot it was picked for); null where
	 * the place does not know, as in a trade. */
	slot: string | null;
}

export type LineTone = "positive" | "negative" | "neutral" | "unusual";

export interface PreviewLine {
	/** A glyph shown before the text: the gift badge's. */
	icon?: "gift";
	/**
	 * A colour sample shown before the text (paints, dyes, tags), as a CSS
	 * background: a colour, or a gradient paint's stops (#1357).
	 */
	swatch?: string;
	text: string;
	tone: LineTone;
}

/** TF2's Unique yellow: the name colour of a plain TF2 item. */
export const TF2_UNIQUE = "#FFD700";

/** Legacy "no description" filler, never shown. */
const EMPTY_DESCRIPTIONS = new Set(["", "no description.", "no description"]);

const LEVEL_RANGE = /^Level (\d+)-(\d+) /;
const HEX6 = /^#?([0-9a-f]{6})$/i;
const TWO_HEX = /^#?([0-9a-f]{6}),#?([0-9a-f]{6})$/i;

const hex = (value: string) => `#${value.toUpperCase()}`;

/** What the item's type does ("Replaces your Battle Cry voice lines..."). */
const previewExplanation = (item: PreviewItem): string | null =>
	item.tf2
		? null
		: (item.typeExplanation ?? itemTypeExplanation((item.type ?? "").trim()));

const NOT_WORD = /[^\p{L}\p{N}]/gu;

/** Letters and digits only, so "voice lines" and "voicelines" compare equal. */
const plain = (text: string) => text.toLowerCase().replaceAll(NOT_WORD, "");

/**
 * The item's own text, without the legacy filler. Left out when it only
 * repeats what the type line above it already says.
 */
export function previewDescription(item: PreviewItem): string | null {
	// Line breaks kept; a legacy written backslash-n is a break too.
	const text = itemDescriptionText(item.description);
	if (EMPTY_DESCRIPTIONS.has(text.toLowerCase())) {
		return null;
	}
	const own = plain(text);
	const said = plain(previewExplanation(item) ?? "");
	return own && said.includes(own) ? null : text;
}

/** Name colour: the quality colour; of a TF2 item TF2's own, its Unique
 * yellow unless the place says another. */
export const previewNameColor = (item: PreviewItem): string =>
	item.tf2 ? (item.tf2.color ?? TF2_UNIQUE) : qualityColor(item.quality);

/**
 * That colour for the name itself. The card is dark in both site themes, so
 * the dark qualities (Corrupted, Exotic) are lightened until they read; its
 * frame and glow keep the true colour.
 */
export function previewNameInk(item: PreviewItem): string {
	const raw = item.tf2
		? previewNameColor(item)
		: qualityHex(normalizeQuality(item.quality) ?? "Common");
	return readablePair(raw)?.dark ?? previewNameColor(item);
}

/**
 * The name as the card shows it: the quality in front, as TF2 writes
 * "Strange Rocket Launcher", except for Common (TF2 leaves out Unique too).
 * "Unusual" goes before it on a title with an effect (#1449), and before all of
 * it the rank of a Strange copy, "Face-Melting" (#316). "Shiny" (#313) comes
 * first of all. A present has no
 * quality of its own (#1778). A copy its owner named shows only that name, in
 * quotes (#1358); `previewLines` says what it really is.
 */
export function previewTitle(item: PreviewItem): string {
	if (item.customName) {
		return shinyName(
			item.shiny,
			unusualName(item.unusual, quoted(item.customName))
		);
	}
	const quality =
		item.tf2 || item.type === PRESENT_TYPE
			? null
			: normalizeQuality(item.quality);
	const name = styledName(shownName(item), item.styles);
	const plainName =
		!quality || quality === "Common" || item.name.startsWith(quality);
	return shinyName(
		item.shiny,
		`${strangePrefix(item.strange)}${unusualName(
			item.unusual,
			plainName ? name : `${quality} ${name}`
		)}`
	);
}

/** "Level 42 Death Cry", "Level 1 to 100 Name Tag", "Primary weapon". */
export function previewKindLine(item: PreviewItem): string | null {
	if (item.tf2) {
		const { slot } = item.tf2;
		if (!slot) {
			return null;
		}
		if (slot.startsWith("Cosmetic")) {
			return "Cosmetic item";
		}
		return slot === "Taunt" || slot === "Watch" ? slot : `${slot} weapon`;
	}
	if (!item.type) {
		return null;
	}
	// "1-100" reads as "H00" in the game's font, so a range is spelled out.
	return itemKindLabel({
		level: item.level ?? null,
		levelRange: item.levelRange ?? null,
		serial: item.serial,
		type: item.type,
	}).replace(LEVEL_RANGE, "Level $1 to $2 ");
}

/** The attribute lines, in TF2's colours (blue, red, grey). */
export function previewLines(item: PreviewItem): PreviewLine[] {
	if (item.tf2) {
		return tf2Lines(item.tf2.look, item.tf2.paint);
	}
	const lines: PreviewLine[] = [];
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	if (item.customName) {
		lines.push({ text: realNameLine(item.name), tone: "neutral" });
	}
	lines.push(...strangeLines(item));
	lines.push(...bountyHeadLines(item));
	lines.push(...unusualLines(item));
	lines.push(...ownPetLines(item));
	const explanation = previewExplanation(item);
	if (explanation) {
		lines.push({
			text: explanation,
			tone: type === "Trash" ? "negative" : "positive",
		});
	}
	if (type === "Chat Dye" && HEX6.test(fn)) {
		lines.push({
			swatch: hex(fn.replace("#", "")),
			text: `Chat colour: ${hex(fn.replace("#", ""))}`,
			tone: "neutral",
		});
	}
	if (type === "Name Dye") {
		const two = TWO_HEX.exec(fn);
		if (two?.[1] && two[2]) {
			lines.push({
				swatch: hex(two[1]),
				text: `Name on RED: ${hex(two[1])}`,
				tone: "neutral",
			});
			lines.push({
				swatch: hex(two[2]),
				text: `Name on BLU: ${hex(two[2])}`,
				tone: "neutral",
			});
		}
	}
	lines.push(...paintLines(item, type));
	if (item.opensAt) {
		lines.push({ text: opensInText(item.opensAt), tone: "neutral" });
	}
	if (item.titleSize) {
		lines.push({
			text: titleSizeLine(item.titleSize.percent),
			tone: "neutral",
		});
	}
	lines.push(...tagLines(item, type));
	if (item.limited) {
		lines.push({ text: "Limited item", tone: "neutral" });
	}
	if (typeof item.count === "number" && item.count > 1) {
		lines.push({ text: `${item.count} copies`, tone: "neutral" });
	}
	lines.push(...giftLines(item));
	return lines;
}

/** A name tag's own colour, or every colour of its words (#1534). */
function tagLines(item: PreviewItem, type: string): PreviewLine[] {
	if (item.paint || !type.includes("Name Tag")) {
		return [];
	}
	const own = HEX6.exec((item.function ?? "").trim())?.[1];
	const colours = (tagColours(item) ?? (own ? `#${own}` : ""))
		.toUpperCase()
		.split(",")
		.filter(Boolean);
	const [first] = colours;
	if (!first) {
		return [];
	}
	return [
		colours.length > 1
			? {
					swatch: `linear-gradient(90deg, ${colours.join(", ")})`,
					text: `Tag colours: ${[...new Set(colours)].join(", ")}`,
					tone: "neutral",
				}
			: { swatch: first, text: `Tag colour: ${first}`, tone: "neutral" },
	];
}

/** The rank and kills of a Strange copy (#316). */
const strangeLines = (item: PreviewItem): PreviewLine[] =>
	item.strange ? [{ text: strangeLine(item.strange), tone: "neutral" }] : [];

/** Whose head a Bounty Head copy is, and what it was worth (#52). */
const bountyHeadLines = (item: PreviewItem): PreviewLine[] =>
	item.head
		? headLines(item.head).map((text) => ({ text, tone: "neutral" }))
		: [];

/** Which pet a pet copy is (#1608). */
const ownPetLines = (item: PreviewItem): PreviewLine[] =>
	item.pet ? petLines(item.pet).map((text) => ({ text, tone: "neutral" })) : [];

/** An Unusual title's effect (#1449), as TF2 writes it. */
const unusualLines = (item: PreviewItem): PreviewLine[] =>
	item.unusual ? [{ text: unusualLine(item.unusual), tone: "unusual" }] : [];

/**
 * Paint (#1357): a painted copy's "Paint Color: Aurora", like TF2, and a
 * Paint Can's paint (the Custom Paint Can's is the owner's pick).
 */
function paintLines(item: PreviewItem, type: string): PreviewLine[] {
	if (item.paint) {
		return [
			{
				swatch: paintBackground(item.paint.spec),
				text: paintLine(item.paint),
				tone: "neutral",
			},
		];
	}
	const look = canLookOf({ function: item.function, name: item.name, type });
	if (!look) {
		return [];
	}
	return [
		{
			swatch: paintBackground(look.spec),
			text: isCustomCan(look)
				? "Paint Color: any colour or gradient you pick"
				: paintLine({ key: look.key, spec: look.spec }),
			tone: "neutral",
		},
	];
}

/** The gift badge's line (#1053), last: who gave the copy and when. */
function giftLines(item: PreviewItem): PreviewLine[] {
	if (!item.gift) {
		return [];
	}
	return [{ icon: "gift", text: giftLine(item.gift), tone: "neutral" }];
}

/** Fields a place may leave out; any of them missing means "read the catalog". */
export const needsCatalog = (item: PreviewItem): boolean =>
	Boolean(item.itemId) &&
	!item.tf2 &&
	[item.type, item.description, item.function].some(
		(field) => field === null || field === undefined
	);

/** The item with the catalog's fields filled in where the place had none. */
export function mergeCatalog(
	item: PreviewItem,
	def: Partial<PreviewItem> | null | undefined
): PreviewItem {
	if (!def) {
		return item;
	}
	return {
		...item,
		colouredName: item.colouredName ?? def.colouredName,
		description: item.description ?? def.description ?? null,
		function: item.function ?? def.function ?? null,
		image: item.image ?? def.image ?? null,
		// Null is an answer: a stack of the player's own copies has no range.
		levelRange:
			item.levelRange === undefined
				? (def.levelRange ?? null)
				: item.levelRange,
		limited: item.limited ?? def.limited ?? null,
		quality: item.quality ?? def.quality ?? null,
		type: item.type ?? def.type ?? null,
		typeExplanation: item.typeExplanation ?? def.typeExplanation ?? null,
	};
}
