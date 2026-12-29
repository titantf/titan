// The words of the Blueprints pages, in one place (no JSX).
import type {
	FreeableLock,
	Slot,
	SlotIssue,
} from "@hype/contracts/blueprint-rules";
import type {
	Blueprint,
	BlueprintCategory,
	BlueprintInput,
	BlueprintOutput,
	CraftLock,
	OwnedItem,
} from "@hype/contracts/blueprints";
import { plainText } from "@hype/contracts/colour-codes";
import type { Route } from "next";

import { countLabel } from "@/lib/format";

import type { InputNeed } from "./fill";

export const CATEGORY_LABEL: Record<BlueprintCategory, string> = {
	reroll: "Re-roll",
	scrap: "Scrap",
	sets: "Sets and supplies",
	tools: "Tools",
	upgrade: "Upgrade",
};

/** `short` is the chip, `why` the sentence. */
export const LOCK_TEXT: Record<CraftLock, { short: string; why: string }> = {
	equipped: { short: "Worn", why: "Worn in a loadout" },
	favourite: { short: "Favourite", why: "Marked as a favourite" },
	listed: { short: "Listed", why: "Listed on the market" },
	trade: { short: "In a trade", why: "Part of an open trade" },
	uncraftable: { short: "Uncraftable", why: "Not usable in crafting" },
};

interface FreeText {
	/** The question before what can't be undone. */
	ask?: { description: string; title: (name: string) => string };
	/** The toast after it. */
	done: string;
	/** The page where the player does it, when it is not done from here. */
	href?: Route;
	/** The button. */
	label: string;
}

/** What frees a locked item, in the words the rest of the site uses. */
export const FREE_TEXT: Record<FreeableLock, FreeText> = {
	equipped: { done: "Unequipped", label: "Unequip" },
	favourite: { done: "Unfavourited", label: "Remove heart" },
	listed: {
		ask: {
			description: "The item goes back to your inventory. Nothing is charged.",
			title: (name) => `Remove your listing of ${name}?`,
		},
		done: "Listing removed",
		label: "Remove listing",
	},
	trade: {
		done: "The trade offer was cancelled.",
		href: "/trading",
		label: "Open trades",
	},
};

/** Where a picked item went, when the server says it. */
export type GoneReason = "sold" | "traded" | "gifted" | "deleted";

export const GONE_TEXT: Record<GoneReason, string> = {
	deleted: "was deleted",
	gifted: "was gifted away",
	sold: "was sold on the market",
	traded: "was traded away",
};

/** Does it take custom weapons? */
export const takesWeapons = ({ inputs }: Blueprint): boolean =>
	inputs.some((input) => input.match.type === "Custom Weapon");

/** Why items that fit stay out until the player picks them. */
export const BY_HAND_TEXT =
	"Mythic, Exotic and Legend weapons, and those you named or described, go in only when you pick them yourself.";

/** 6 → "No. 06". */
export const sheetNumber = (n: number): string =>
	`No. ${String(n).padStart(2, "0")}`;

const plural = (noun: string, n: number) => (n === 1 ? noun : `${noun}s`);

/** "Rare trail", "Common item", or the item's name for an exact item. */
export function inputNoun(input: BlueprintInput, n = 1): string {
	const { itemId, quality, type } = input.match;
	if (itemId) {
		return plainText(input.item?.name) || "item";
	}
	const noun = plural(type ? type.toLowerCase() : "item", n);
	return quality ? `${quality} ${noun}` : noun;
}

/** "5 Rare items", "3 copies of one Common item", "2 × Scrap Dust". */
export function inputPhrase(input: BlueprintInput, n = input.count): string {
	if (input.match.itemId) {
		return input.count === 1 ? inputNoun(input) : `${n} × ${inputNoun(input)}`;
	}
	if (input.same) {
		return `${input.count} copies of one ${inputNoun(input)}`;
	}
	const noun = inputNoun(input, n);
	return input.match.quality ? `${n} ${noun}` : `${n} ${noun} of any quality`;
}

/** "1 × Scrap Dust" or "1 random Uncommon item". */
export function outputPhrase(output: BlueprintOutput): string {
	return output.kind === "fixed"
		? `${output.quantity} × ${plainText(output.item.name)}`
		: `1 random ${output.quality} item`;
}

export const outputQuality = (output: BlueprintOutput): string =>
	output.kind === "fixed" ? output.item.quality : output.quality;

const LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/** "1 Epic item and 2 × Refined Dust", or "" when nothing is missing. */
export function missingText(needs: readonly InputNeed[], max = 3): string {
	const parts = needs
		.filter((need) => need.have < need.need)
		.map((need) => inputPhrase(need.input, need.need - need.have));
	if (parts.length <= max) {
		return LIST.format(parts);
	}
	const shown = parts.slice(0, max - 1);
	return LIST.format([...shown, `${parts.length - shown.length} more`]);
}

/** What is wrong with a slot, as a short sentence. */
export function issueText(issue: SlotIssue, gone?: GoneReason): string {
	switch (issue.code) {
		case "empty":
			return "Empty";
		case "gone":
			return gone
				? `This item ${GONE_TEXT[gone]}`
				: "No longer in your inventory";
		case "locked":
			return `${LOCK_TEXT[issue.lock].why} now`;
		case "mismatch":
			return "Does not fit this slot";
		case "repeat":
			return "Already in another slot";
		default:
			return "Not a copy of the same item";
	}
}

const GONE_SHORT: Record<GoneReason, string> = {
	deleted: "Deleted",
	gifted: "Gifted",
	sold: "Sold",
	traded: "Traded",
};

/**
 * The short word under a slot whose item cannot be used any more ("Sold",
 * "Worn"), or undefined for a slot that is fine or only empty.
 */
export function issueChip(
	issue: SlotIssue | undefined,
	gone?: GoneReason
): string | undefined {
	if (!issue || issue.code === "empty") {
		return;
	}
	if (issue.code === "gone") {
		return gone ? GONE_SHORT[gone] : "Gone";
	}
	return issue.code === "locked"
		? LOCK_TEXT[issue.lock].short
		: issueText(issue);
}

/** What a screen reader hears for a slot of the sheet. */
export function slotLabel(
	slot: Slot,
	picked: OwnedItem | undefined,
	issue: string | undefined,
	destroyed: boolean
): string {
	if (!picked) {
		return `Slot ${slot.number}, empty. Takes ${inputPhrase(slot.input, 1)}`;
	}
	const name = `Slot ${slot.number}: ${picked.quality} ${picked.name}`;
	if (destroyed) {
		return `${name}, destroyed`;
	}
	return `${name}. ${issue ? `${issue}. ` : ""}Take it out`;
}

/** The workbench line next to the Craft button: what is still to do. */
export function craftHint({
	ok,
	slots,
	empty,
	lost,
	limit,
}: {
	/** Every slot holds a usable item. */
	ok: boolean;
	slots: number;
	empty: number;
	/** Picked items that are no longer in the inventory. */
	lost: number;
	/** Crafts left today, or null without a limit. */
	limit: number | null;
}): string {
	if (limit === 0) {
		return "Daily limit reached";
	}
	if (lost > 0) {
		return `Replace ${countLabel(lost, "item")} that ${lost === 1 ? "is" : "are"} gone`;
	}
	if (ok) {
		return `Ready. This destroys ${countLabel(slots, "item")}.`;
	}
	return empty > 0
		? `${countLabel(empty, "slot")} to fill`
		: "Some items cannot be used any more";
}

/** Under a finished craft, when it cannot be made again right now. */
export const againText = (limit: number | null): string =>
	limit === 0
		? "Daily limit reached. It resets at 00:00 UTC."
		: "You do not have the items to craft this again";
