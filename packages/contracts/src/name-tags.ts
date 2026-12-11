// Name tags around a player's name, shared by the server, the web and the
// rule the titan-chat plugin ports (titan-chat/nametags.sp): one tag in front
// of the name (loadout slot 3, `nametag`), one after it (slot 60,
// `nametagpost`). Imports only ./colour-codes (also import free): client
// components read these rules.

import { colourRuns, firstColour, plainText } from "./colour-codes";

/** Loadout slot ids of the two name tag slots. */
export const NAME_TAG_SLOT = { back: 60, front: 3 } as const;

/** Snapshot keys of the two slots (`loadout.slots.<key>`, game contract). */
export const NAME_TAG_SLOT_KEY = {
	back: "nametagpost",
	front: "nametag",
} as const;

export type NameSlot = keyof typeof NAME_TAG_SLOT;

/** The other name tag slot of `slot` (a loadout slot id), or null. */
export function otherNameTagSlot(slot: number): number | null {
	if (slot === NAME_TAG_SLOT.front) {
		return NAME_TAG_SLOT.back;
	}
	return slot === NAME_TAG_SLOT.back ? NAME_TAG_SLOT.front : null;
}

/** A run of a tag's words in one colour (hex without "#", lower case). */
export interface NameTagRun {
	color: string;
	text: string;
}

/** One worn name tag, as every surface draws it. */
export interface NameTag {
	/** Hex without "#" (the item's `function`), "" for the default text colour. */
	color: string;
	/**
	 * Set when the item name carries `#rrggbb` codes that change the colour
	 * mid-tag (Mythic Black Knight: "#5773f1Bl#6a74eea#7374ecck Knight"). The
	 * legacy plugin turned every code into a colour switch (chat/stock.sp
	 * `FormatName`): the tag starts in `color`, each code colours what
	 * follows. The runs together read `text`.
	 */
	runs?: NameTagRun[];
	/** The words on the tag: the item name without "Name Tag: " and "*". */
	text: string;
}

/** The tags of a player's current preset; absent or null when none is worn. */
export interface NameTags {
	back?: NameTag | null;
	front?: NameTag | null;
}

const HEX = /^#?(?<hex>[0-9a-f]{6})$/iu;

/** Legacy: a "*" in the item name meant "print after the name". */
export const isBackMade = (itemName: string): boolean => itemName.includes("*");

/**
 * The coloured runs of a tag's words (`colourRuns`, ./colour-codes), with
 * the spaces around the tag and runs of only spaces at its ends dropped.
 */
function tagRuns(coded: string, base: string): NameTagRun[] {
	const runs = colourRuns(coded, base);
	const worded = runs.map((r) => r.text.trim() !== "");
	const first = worded.indexOf(true);
	if (first < 0) {
		return [];
	}
	const kept = runs.slice(first, worded.lastIndexOf(true) + 1);
	const [head] = kept;
	if (head) {
		kept[0] = { ...head, text: head.text.trimStart() };
	}
	const end = kept.length - 1;
	const tail = kept[end];
	if (tail) {
		kept[end] = { ...tail, text: tail.text.trimEnd() };
	}
	return kept;
}

/**
 * The words and colours a name tag item prints, the way the legacy plugin
 * printed it (chat/stock.sp `FormatName`): "Limited Name Tag: " and
 * "Name Tag: " are removed, so is "*"; the tag starts in the item's
 * `function` colour (else its first code) and every `#rrggbb` code in the
 * name switches the colour from there on (`runs`).
 */
export function tagFromItem(item: {
	function?: string | null;
	name: string;
}): NameTag {
	const own = (
		HEX.exec((item.function ?? "").trim())?.[1] ?? firstColour(item.name)
	).toLowerCase();
	const coded = item.name
		.replaceAll("Limited Name Tag: ", "")
		.replaceAll("Name Tag: ", "")
		.replaceAll("*", "")
		.replaceAll("''", "'");
	const text = plainText(coded).trim();
	const runs = tagRuns(coded, own);
	return runs.length > 1 || (runs.length === 1 && runs[0]?.color !== own)
		? { color: own, runs, text }
		: { color: own, text };
}

/** The coloured runs of a tag: its `runs`, or the whole text in its colour. */
export const runsOfTag = (tag: NameTag): NameTagRun[] =>
	tag.runs?.length ? tag.runs : [{ color: tag.color, text: tag.text }];

/** Letters as a reader counts them (the site). */
export const charLength = (text: string): number => [...text].length;

const encoder = new TextEncoder();
/** UTF-8 bytes, what TF2's chat line counts: "é" is 2, "★" is 3. */
export const byteLength = (text: string): number => encoder.encode(text).length;

/**
 * Room for "front tag + name + back tag" in each place.
 * - gameChat: bytes. A TF2 chat line (SayText2) carries 252 bytes; 48 for the
 *   name block leaves the 127 byte message, "*DEAD*(TEAM)", the colour codes
 *   and a plain chat prefix their room. titan-chat uses the same number
 *   (`NAME_TAG_ROOM`, titan-chat/nametags.sp).
 * - siteList: letters, in post, chat and list rows on a wide screen.
 * - sitePhone: letters, in the same rows on a phone.
 * The profile header has no limit: it wraps.
 */
export const NAME_ROOM = { gameChat: 48, siteList: 40, sitePhone: 32 } as const;

export interface NameParts {
	back?: string | null;
	front?: string | null;
	name: string;
}

export interface NameFit {
	back: boolean;
	front: boolean;
	/** Length with every worn tag. */
	need: number;
	/** Length of what is shown. */
	used: number;
}

/**
 * The one rule, for every place: a tag is shown whole or not at all, and the
 * name is never cut for a tag. Both tags when they fit; else the front tag
 * alone; else the back tag alone; else the bare name. Each tag costs its
 * length plus one space.
 */
export function fitName(
	parts: NameParts,
	room: number,
	measure: (text: string) => number = charLength
): NameFit {
	const front = parts.front?.trim() ?? "";
	const back = parts.back?.trim() ?? "";
	const size = (withFront: boolean, withBack: boolean) =>
		measure(parts.name) +
		(withFront ? measure(front) + 1 : 0) +
		(withBack ? measure(back) + 1 : 0);
	const need = size(Boolean(front), Boolean(back));
	const tries: [boolean, boolean][] = [
		[true, true],
		[true, false],
		[false, true],
	];
	for (const [withFront, withBack] of tries) {
		const worn = (!withFront || front) && (!withBack || back);
		if (worn && size(withFront, withBack) <= room) {
			return {
				back: withBack,
				front: withFront,
				need,
				used: size(withFront, withBack),
			};
		}
	}
	return { back: false, front: false, need, used: size(false, false) };
}

/* -------------------------------- name dyes -------------------------------- */

/**
 * A Name Dye's `function` is "<red hex>,<blu hex>": RED first. titan-chat
 * (cache.sp), titan-items (`Slots_NameDye`) and the legacy plugin read it in
 * this order; every writer goes through `nameDyeFunction`.
 */
export function nameDyeFunction(red: string, blu: string): string {
	return `${red},${blu}`;
}

/** The two colours of a Name Dye `function` (hex, lower case, no "#"), or null. */
export function parseNameDye(
	fn: string | null | undefined
): { blu: string; red: string } | null {
	const [red, blu] = (fn ?? "").split(",");
	const r = HEX.exec((red ?? "").trim())?.[1];
	const b = HEX.exec((blu ?? "").trim())?.[1];
	return r && b ? { blu: b.toLowerCase(), red: r.toLowerCase() } : null;
}
