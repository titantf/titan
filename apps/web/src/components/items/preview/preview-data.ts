// What the item preview (the TF2 style hover card) shows, worked out from the
// item's own data. Pure: no React, so the lines are tested on their own.
// Every line comes from a field of the item; nothing is made up. When a
// field is missing the line is left out.

import type { BountyHead } from "@hype/contracts/bounty-head";
import type { ItemGiftView } from "@hype/contracts/item-origin";
import { type ItemPaint, paintLine } from "@hype/contracts/item-paint";
import type { ItemLevelRange } from "@hype/contracts/item-schema";
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { normalizeQuality, qualityColor } from "@hype/contracts/items";
import {
	type UnusualEffectView,
	unusualLine,
	unusualName,
} from "@hype/contracts/unusual-effects";
import type { WeaponWear } from "@hype/contracts/weapon-wear";
import type { ReactNode } from "react";

import { headLines } from "@/components/bounty-heads/head-text";
import { itemDescriptionText } from "@/lib/item-description";

import { canLookOf, paintBackground } from "../../paint/paint-look";
import { giftLine } from "../gift-line";
import { itemKindLabel } from "../item-type-info";

/** A site item (or a TF2 item from the TF2 builder) as the preview reads it. */
export interface PreviewItem {
	/** The legacy colour of drawn titles and dyes (ItemImg `color`). */
	color?: string | null;
	/** Copies held, when the place showing it knows. */
	count?: number | null;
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
	/**
	 * Item definition id. When the place showing the item has only some of
	 * its fields, the rest is read from GET /api/inventory/catalog/:id.
	 */
	itemId?: string | null;
	level?: number | null;
	levelRange?: ItemLevelRange | null;
	limited?: boolean | null;
	name: string;
	/** A painted name tag or title copy (#1357): "Paint Color: ..." line. */
	paint?: ItemPaint | null;
	quality?: string | null;
	/** Serial of this copy, when the place shows one: links to its history. */
	serial?: number | null;
	/** A TF2 item from the TF2 builder (no site quality, level or function). */
	tf2?: Tf2PreviewItem | null;
	type?: string | null;
	typeExplanation?: string | null;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
	/** Durability left of a weapon kept in MvM (#1599). */
	wear?: WeaponWear | null;
}

export interface Tf2PreviewItem {
	/** Backpack icon, as the catalog names it. */
	icon: string;
	/** The paint on it, as 0xRRGGBB, and the paint can's name. */
	paint?: { color: number; name: string | null } | null;
	/** "Primary", "Melee", "Cosmetic" (the slot it was picked for). */
	slot: string;
}

export type LineTone = "positive" | "negative" | "neutral";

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

/** Name colour: the quality colour, or TF2's Unique yellow for TF2 items. */
export const previewNameColor = (item: PreviewItem): string =>
	item.tf2 ? TF2_UNIQUE : qualityColor(item.quality);

/**
 * The name as the card shows it: the quality in front, as TF2 writes
 * "Strange Rocket Launcher", except for Common (TF2 leaves out Unique too).
 * "Unusual" goes before it on a title with an effect (#1449).
 */
export function previewTitle(item: PreviewItem): string {
	const quality = item.tf2 ? null : normalizeQuality(item.quality);
	if (!quality || quality === "Common" || item.name.startsWith(quality)) {
		return unusualName(item.unusual, item.name);
	}
	return unusualName(item.unusual, `${quality} ${item.name}`);
}

/** "Level 42 Death Cry", "Level 1 to 100 Name Tag", "Primary weapon". */
export function previewKindLine(item: PreviewItem): string | null {
	if (item.tf2) {
		const { slot } = item.tf2;
		return slot.startsWith("Cosmetic") ? "Cosmetic item" : `${slot} weapon`;
	}
	if (!item.type) {
		return null;
	}
	// "1-100" reads as "H00" in the game's font, so a range is spelled out.
	return itemKindLabel({
		level: item.level ?? null,
		levelRange: item.levelRange ?? null,
		type: item.type,
	}).replace(LEVEL_RANGE, "Level $1 to $2 ");
}

/** The attribute lines, in TF2's colours (blue, red, grey). */
export function previewLines(item: PreviewItem): PreviewLine[] {
	const lines: PreviewLine[] = [];
	if (item.tf2) {
		if (item.tf2.paint) {
			const swatch = `#${item.tf2.paint.color.toString(16).padStart(6, "0")}`;
			lines.push({
				swatch,
				text: `Paint Color: ${item.tf2.paint.name ?? swatch.toUpperCase()}`,
				tone: "neutral",
			});
		}
		return lines;
	}
	const type = (item.type ?? "").trim();
	const fn = (item.function ?? "").trim();
	lines.push(...bountyHeadLines(item));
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
	lines.push(...unusualLines(item));
	if (type.includes("Name Tag") && HEX6.test(fn) && !item.paint) {
		lines.push({
			swatch: hex(fn.replace("#", "")),
			text: `Tag colour: ${hex(fn.replace("#", ""))}`,
			tone: "neutral",
		});
	}
	if (item.limited) {
		lines.push({ text: "Limited item", tone: "neutral" });
	}
	if (typeof item.count === "number" && item.count > 1) {
		lines.push({ text: `${item.count} copies`, tone: "neutral" });
	}
	lines.push(...giftLines(item));
	return lines;
}

/** Whose head a Bounty Head copy is, and what it was worth (#52). */
const bountyHeadLines = (item: PreviewItem): PreviewLine[] =>
	item.head
		? headLines(item.head).map((text) => ({ text, tone: "neutral" }))
		: [];

/** An Unusual title's effect (#1449), as TF2 writes it. */
const unusualLines = (item: PreviewItem): PreviewLine[] =>
	item.unusual ? [{ text: unusualLine(item.unusual), tone: "positive" }] : [];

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
			text: look.can
				? paintLine({ key: look.key, spec: look.spec })
				: "Paint Color: any colour or gradient you pick",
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
		description: item.description ?? def.description ?? null,
		function: item.function ?? def.function ?? null,
		image: item.image ?? def.image ?? null,
		levelRange: item.levelRange ?? def.levelRange ?? null,
		limited: item.limited ?? def.limited ?? null,
		quality: item.quality ?? def.quality ?? null,
		type: item.type ?? def.type ?? null,
		typeExplanation: item.typeExplanation ?? def.typeExplanation ?? null,
	};
}
