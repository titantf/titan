// What the Auto slot window (#1772) remembers, asks the server and says. Kept
// in this browser. Pure apart from the storage, so it is tested without a page.
import {
	AUTO_SLOT_KEEP_MAX,
	AUTO_SLOT_NEVER,
	AUTO_SLOT_ORDERS,
	type AutoSlotChoices,
	type AutoSlotCopy,
	type AutoSlotLeft,
	type AutoSlotNever,
	type AutoSlotOrder,
	type AutoSlotPreview,
	type AutoSlotSection,
} from "@hype/contracts/collection-auto-slot";
import type {
	CollectionItem,
	CollectionSection,
} from "@hype/contracts/inventory";
import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";

import { formatNumber } from "@/lib/format";

const KEY = "titan.collection.auto-slot";

/** The safest choices: the last copy and every special one stay. */
export const AUTO_SLOT_DEFAULTS: AutoSlotChoices = {
	moreThan: 1,
	never: [...AUTO_SLOT_NEVER],
	order: "lowest",
	qualities: null,
	sections: null,
};

export const ORDER_WORDS: Record<AutoSlotOrder, string> = {
	highest: "Highest level first",
	lowest: "Lowest level first",
	newest: "Newest first",
	oldest: "Oldest first",
};

export const NEVER_WORDS: Record<AutoSlotNever, string> = {
	changed: "Renamed, resized or restyled",
	equipped: "Equipped",
	favourite: "Favourites",
	painted: "Painted",
	shiny: "Shiny",
	unusual: "Unusual",
};

const LEFT_WORDS: Record<AutoSlotLeft, string> = {
	broken: "broken",
	changed: "renamed, resized or restyled",
	equipped: "equipped",
	favourite: "favourite",
	few: "with too few copies",
	painted: "painted",
	shiny: "Shiny",
	trade: "in a trade",
	unusual: "Unusual",
	wrapped: "gift wrapped",
};

/** The known ones of a stored list; null when it is none or empty. */
function known<T extends string>(
	value: unknown,
	all?: readonly T[]
): T[] | null {
	if (!Array.isArray(value)) {
		return null;
	}
	const list = value.filter(
		(one): one is T =>
			typeof one === "string" && (!all || all.includes(one as T))
	);
	return list.length > 0 ? list : null;
}

/** Stored choices; whatever is missing or odd gets the safe default. */
export function parseChoices(raw: string | null): AutoSlotChoices {
	let stored: Record<string, unknown> = {};
	try {
		const saved: unknown = JSON.parse(raw ?? "{}");
		if (saved && typeof saved === "object") {
			stored = { ...saved };
		}
	} catch {
		// Not ours: the defaults.
	}
	const { moreThan, never, order, qualities, sections } = stored;
	return {
		moreThan: Number.isInteger(moreThan)
			? keepOf(Number(moreThan))
			: AUTO_SLOT_DEFAULTS.moreThan,
		// An empty list is a choice of its own: nothing optional is kept back.
		never:
			Array.isArray(never) && never.length === 0
				? []
				: (known(never, AUTO_SLOT_NEVER) ?? AUTO_SLOT_DEFAULTS.never),
		order:
			AUTO_SLOT_ORDERS.find((one) => one === order) ?? AUTO_SLOT_DEFAULTS.order,
		qualities: known(qualities, ITEM_QUALITIES),
		sections: known<string>(sections),
	};
}

/** A "more than X copies" the server takes. */
export function keepOf(value: number): number {
	return Math.min(AUTO_SLOT_KEEP_MAX, Math.max(0, Math.trunc(value) || 0));
}

export function readChoices(): AutoSlotChoices {
	try {
		return parseChoices(window.localStorage.getItem(KEY));
	} catch {
		return AUTO_SLOT_DEFAULTS;
	}
}

export function saveChoices(choices: AutoSlotChoices): void {
	try {
		window.localStorage.setItem(KEY, JSON.stringify(choices));
	} catch {
		// Private mode: the choices hold while the window is open.
	}
}

/** The sections and rarities the window has a button for now. */
interface Offered {
	qualities: readonly { value: ItemQuality }[];
	sections: readonly { value: string }[];
}

/**
 * The choices as the window shows them. A remembered section or rarity with
 * nothing left to slot has no button, so it does not count; without any other,
 * "All" is on and all of them are asked for.
 */
export function shownChoices(
	choices: AutoSlotChoices,
	{ qualities, sections }: Offered
): AutoSlotChoices {
	const some = <T extends string>(
		chosen: readonly T[] | null,
		options: readonly { value: T }[]
	): T[] | null => {
		const on = (chosen ?? []).filter((one) =>
			options.some(({ value }) => value === one)
		);
		return on.length > 0 ? on : null;
	};
	return {
		...choices,
		qualities: some(choices.qualities, qualities),
		sections: some(choices.sections, sections),
	};
}

/** The query of the preview route. */
export const previewQuery = ({
	moreThan,
	never,
	order,
	qualities,
	sections,
}: AutoSlotChoices) => ({
	moreThan,
	never: never.join(",") || "none",
	order,
	qualities: qualities?.join(","),
	sections: sections?.join(","),
});

export interface CopyGroup extends AutoSlotSection {
	copies: AutoSlotCopy[];
}

/** The copies under the first section they fill, each of them once. */
export const groupCopies = ({
	copies,
	sections,
}: AutoSlotPreview): CopyGroup[] =>
	sections.flatMap((section) => {
		const own = copies.filter((copy) => copy.sections[0] === section.key);
		return own.length > 0 ? [{ ...section, copies: own }] : [];
	});

/** Missing items the player has a copy of; none where a section needs none. */
export const readyOf = ({
	items,
	optional,
}: Pick<CollectionSection, "items" | "optional">): CollectionItem[] =>
	optional ? [] : items.filter((item) => item.available && !item.owned);

export const xpOfCopies = (copies: readonly AutoSlotCopy[]): number =>
	copies.reduce((sum, { xp }) => sum + xp, 0);

/** "1 item", "24 items". */
export const itemsText = (n: number): string =>
	`${formatNumber(n)} ${n === 1 ? "item" : "items"}`;

/** "Left alone: 4 with too few copies, 1 in a trade." */
export const leftLine = (left: AutoSlotPreview["left"]): string | null =>
	left.length > 0
		? `Left alone: ${left
				.map(
					({ count, reason }) => `${formatNumber(count)} ${LEFT_WORDS[reason]}`
				)
				.join(", ")}.`
		: null;

/** The line under a tile and for a screen reader. */
export const copyLines = ({ item, owned }: AutoSlotCopy): string[] => [
	typeof item.level === "number" ? `Level ${item.level}` : "No level",
	`1 of ${formatNumber(owned)}`,
];
