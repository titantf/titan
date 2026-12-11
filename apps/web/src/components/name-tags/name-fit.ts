// Rules of the two name tags in each place of the site and in the editor:
// which tags each place leaves out, the notes that say so, and what happens
// when the same tag is picked for both slots. The shared rule (`fitName`,
// `tagFromItem`, the room of each place) is @hype/contracts/name-tags.
import type { NameParts } from "@hype/contracts/name-tags";
import {
	byteLength,
	fitName,
	isBackMade,
	NAME_ROOM,
	parseNameDye,
	tagFromItem,
} from "@hype/contracts/name-tags";

import type {
	NameDyes,
	NameSlot,
	NameSlots,
	NameTag,
	NameTags,
	SlotValue,
	TagItem,
} from "./types";

export {
	byteLength,
	charLength,
	fitName,
	isBackMade,
	NAME_ROOM,
	tagFromItem,
} from "@hype/contracts/name-tags";

const HEX = /^#?(?<hex>[0-9a-f]{6})$/iu;

const partsOf = (tags: NameTags, name: string): NameParts => ({
	back: tags.back?.text,
	front: tags.front?.text,
	name,
});

/** The tags game chat prints for `name`, and the fit they came from. */
export function gameChatFit(tags: NameTags, name: string) {
	const fit = fitName(partsOf(tags, name), NAME_ROOM.gameChat, byteLength);
	return {
		fit,
		tags: {
			back: fit.back ? tags.back : null,
			front: fit.front ? tags.front : null,
		} satisfies NameTags,
	};
}

/** "always", "wide" (hidden on a phone) or "never", per tag, for a list row. */
export type TagShow = "always" | "wide" | "never";

export function siteListFit(
	tags: NameTags,
	name: string
): Record<NameSlot, TagShow> {
	const wide = fitName(partsOf(tags, name), NAME_ROOM.siteList);
	const phone = fitName(partsOf(tags, name), NAME_ROOM.sitePhone);
	// A phone never shows more than a wide screen does.
	const show = (onWide: boolean, onPhone: boolean): TagShow => {
		if (!onWide) {
			return "never";
		}
		return onPhone ? "always" : "wide";
	};
	return {
		back: show(wide.back, phone.back),
		front: show(wide.front, phone.front),
	};
}

const quoted = (tags: (NameTag | null | undefined | false)[]) =>
	tags
		.filter((tag): tag is NameTag => Boolean(tag))
		.map((tag) => `"${tag.text}"`)
		.join(" and ");

export interface LeftOutNote {
	/** Only phones leave the tag out: worth knowing, not a problem. */
	phoneOnly: boolean;
	text: string;
}

/** A plain sentence for every place that leaves a tag out. Empty when all fits. */
export function leftOutNotes(tags: NameTags, name: string): LeftOutNote[] {
	const game = gameChatFit(tags, name);
	const site = siteListFit(tags, name);
	const notes: LeftOutNote[] = [];
	const gameOut = quoted([
		!game.fit.front && tags.front,
		!game.fit.back && tags.back,
	]);
	if (gameOut) {
		notes.push({
			phoneOnly: false,
			text: `Too long for game chat: ${gameOut} will not show there. Your name with every tag needs ${game.fit.need} characters, the chat line has room for ${NAME_ROOM.gameChat}.`,
		});
	}
	const never = quoted([
		site.front === "never" && tags.front,
		site.back === "never" && tags.back,
	]);
	if (never) {
		notes.push({
			phoneOnly: false,
			text: `Too long for post and chat rows on the site: ${never} will not show there. Your profile shows every tag.`,
		});
	}
	const phone = quoted([
		site.front === "wide" && tags.front,
		site.back === "wide" && tags.back,
	]);
	if (phone) {
		notes.push({
			phoneOnly: true,
			text: `On a phone, post and chat rows leave out ${phone}. Your profile shows every tag.`,
		});
	}
	return notes;
}

export const isTagItem = (value: SlotValue): value is TagItem =>
	value !== null && value !== "random";

/** The same tag (same item) can not be worn in both slots. */
export const sameTag = (a: SlotValue, b: SlotValue): boolean =>
	isTagItem(a) && isTagItem(b) && a.itemId === b.itemId;

/** Two slot values that hold the same thing. */
export const sameValue = (a: SlotValue, b: SlotValue): boolean =>
	a === b || sameTag(a, b);

export const otherSlot = (slot: NameSlot): NameSlot =>
	slot === "front" ? "back" : "front";

/**
 * Put `value` in `slot`. A tag worn in the other slot moves: the other slot
 * is emptied (`moved`), so the player never needs to unequip it first.
 */
export function equipTag(
	slots: NameSlots,
	slot: NameSlot,
	value: SlotValue
): { moved: boolean; slots: NameSlots } {
	const other = otherSlot(slot);
	const moved = sameTag(slots[other], value);
	const next = { ...slots, [slot]: value };
	if (moved) {
		next[other] = null;
	}
	return { moved, slots: next };
}

/**
 * The dyes among a preset's slots. Name Dye is "red,blu" (`parseNameDye`)
 * and Chat Dye one hex, the way titan-chat reads `function` (cache.sp).
 */
export function dyesOfSlots(
	slots: { category: string; item: { function: string } | null }[]
): NameDyes {
	const fn = (category: string) =>
		slots.find((slot) => slot.category === category)?.item?.function ?? "";
	const chat = HEX.exec(fn("Chat Dye").trim())?.[1]?.toLowerCase();
	// The plugin needs both colours, or it keeps the team colours.
	const dye = parseNameDye(fn("Name Dye"));
	return {
		chat,
		...(dye ? { nameBlu: dye.blu, nameRed: dye.red } : {}),
	};
}

/** Stands in for a "random" slot in previews. */
export const RANDOM_TAG: NameTag = { color: "", text: "(random tag)" };

const tagOf = (value: SlotValue): NameTag | null => {
	if (value === null) {
		return null;
	}
	return value === "random" ? RANDOM_TAG : tagFromItem(value);
};

/**
 * What the slots print: the slot decides the side. `hasBackSlot: false` is
 * a server without slot 60: one slot, and a starred tag in it prints after
 * the name (titan-chat's rule before the second slot).
 */
export function tagsOfSlots(slots: NameSlots, hasBackSlot = true): NameTags {
	const { front } = slots;
	if (!hasBackSlot && isTagItem(front) && isBackMade(front.name)) {
		return { back: tagOf(front), front: null };
	}
	return { back: tagOf(slots.back), front: tagOf(front) };
}
