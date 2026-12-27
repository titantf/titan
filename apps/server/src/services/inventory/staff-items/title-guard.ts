// Titles the site hands out (#945): a store item with a `titleKey` belongs to
// services/titles/grants.ts, which gives it to the holders of a role, a
// subscription or a result and takes it back. Staff may change its name,
// colour, picture and quality; they may not retire it (holders would keep a
// title nobody can be given any more) or make it sellable, tradable or
// another type. A community title (#192) is the owners' list: only root changes
// anything of it.
import { isTitleItemType } from "@hype/contracts/player-titles";
import {
	STAFF_ITEM_FIELD_BY_KEY,
	type StaffItemFieldChange,
	type StaffItemFieldKey,
} from "@hype/contracts/staff-item-registry";
import { isCommunityTitleKey } from "@hype/contracts/title-keys";
import type { mongoose } from "@hype/db";

import {
	communityTitleItems,
	titleWords,
} from "../../titles/community-title-items";
import { StaffItemError } from "./rules";

/** Fields of a managed title that stay as the site set them. */
export const MANAGED_TITLE_FIELDS: readonly StaffItemFieldKey[] = [
	"currency",
	"currencyPrice",
	"isGiftable",
	"isMarketable",
	"isTradable",
	"price",
	"type",
];

/** Why a bulk action leaves a managed title alone. */
export const MANAGED_TITLE_SKIP = "a title the site hands out";

/** Whether the item is a title the site hands out. */
export const isManagedTitle = (item: { titleKey?: string | null }): boolean =>
	typeof item.titleKey === "string" && item.titleKey !== "";

/** Retiring a managed title is refused. */
export function assertNotManagedTitle(item: {
	titleKey?: string | null;
}): void {
	if (isManagedTitle(item)) {
		throw new StaffItemError(
			409,
			"ITEM_TITLE_MANAGED",
			"This title is handed out by the site. It cannot be retired."
		);
	}
}

/**
 * An edit of a managed title may not touch MANAGED_TITLE_FIELDS, and an edit
 * of a community title is for root.
 */
export function assertManagedTitleEdit(
	item: { titleKey?: string | null },
	changes: readonly StaffItemFieldChange[],
	isRoot = false
): void {
	if (!isManagedTitle(item)) {
		return;
	}
	if (!isRoot && isCommunityTitleKey(item.titleKey ?? "")) {
		throw new StaffItemError(
			403,
			"ITEM_TITLE_ROOT",
			"Only the owners can change a community title."
		);
	}
	const locked = changes.find((change) =>
		MANAGED_TITLE_FIELDS.includes(change.field)
	);
	if (locked) {
		throw new StaffItemError(
			409,
			"ITEM_TITLE_MANAGED",
			`This title is handed out by the site. ${STAFF_ITEM_FIELD_BY_KEY[locked.field].label} cannot change.`
		);
	}
}

/**
 * A title item that staff make or rename may not show the words of a community
 * title (#192): it could be sold, traded or dropped, and would read like one.
 * An edit that leaves the name and the type alone passes.
 */
export async function assertNotCommunityWords(
	item: { name: string; titleKey?: string | null; type: string },
	changes: readonly StaffItemFieldChange[],
	session: mongoose.ClientSession
): Promise<void> {
	const renamed = changes.some(
		({ field }) => field === "name" || field === "type"
	);
	if (!(renamed && isTitleItemType(item.type)) || isManagedTitle(item)) {
		return;
	}
	const words = titleWords(item.name);
	const titles = await communityTitleItems(session);
	if (titles.some((title) => titleWords(title.name) === words)) {
		throw new StaffItemError(
			409,
			"ITEM_TITLE_COMMUNITY",
			"This is the name of a community title. Only the owners give those."
		);
	}
}
