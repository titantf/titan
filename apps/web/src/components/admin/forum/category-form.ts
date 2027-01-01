// The category form of the forum manager: what is typed, what is checked
// before sending, and what is sent to POST / PATCH /api/forum/categories.
import type { StaffForumCategory } from "@hype/contracts/staff-content";

import { changedFields } from "@/lib/changed-fields";

const LEADING_HASH_RE = /^#/;

export interface CategoryDraft {
	color: string;
	description: string;
	icon: string;
	name: string;
}

export const NAME_MAX = 60;
export const DESCRIPTION_MAX = 1000;
export const ICON_MAX = 100;

/** The server's placeholder for a category without a description. */
const NO_DESCRIPTION = "No description.";

const HEX_RE = /^[0-9a-f]{3,8}$/i;

/** "#FFaa00 " → "FFaa00": the API stores the colour without the hash. */
export const cleanColor = (value: string): string =>
	value.trim().replace(LEADING_HASH_RE, "");

export const toDraft = (
	category?: StaffForumCategory | null
): CategoryDraft => ({
	color: category?.color ?? "",
	description:
		category && category.description !== NO_DESCRIPTION
			? category.description
			: "",
	icon: category?.icon ?? "",
	name: category?.name ?? "",
});

/** Message for a colour that is not a hex value; null when it is fine or empty. */
export function colorError(value: string): string | null {
	const color = cleanColor(value);
	if (!color || HEX_RE.test(color)) {
		return null;
	}
	return "Use a hex colour such as 3b82f6.";
}

export interface CategoryBody {
	/** Empty: no colour. */
	color: string;
	description: string;
	icon: string;
	name: string;
	priority?: number;
}

/**
 * Request body. An empty colour is sent too: it takes the old one away. A new
 * category gets `priority` so it lands at the end of the list.
 */
export function toBody(draft: CategoryDraft, priority?: number): CategoryBody {
	return {
		color: cleanColor(draft.color),
		description: draft.description.trim(),
		icon: draft.icon.trim(),
		name: draft.name.trim(),
		...(priority === undefined ? {} : { priority }),
	};
}

/** What an edit of `category` sends: only what was changed in the form. */
export const toChanges = (
	draft: CategoryDraft,
	category: StaffForumCategory
): Partial<CategoryBody> =>
	changedFields(toBody(draft), toBody(toDraft(category)));

/** Priority that sorts after every existing category. */
export const nextPriority = (items: readonly { priority: number }[]): number =>
	items.reduce((max, c) => Math.max(max, c.priority), -1) + 1;

/** `ids` with the item at `index` moved one place up (-1) or down (+1). */
export function moved(
	ids: readonly string[],
	index: number,
	step: -1 | 1
): string[] {
	const target = index + step;
	if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) {
		return [...ids];
	}
	const next = [...ids];
	const [item] = next.splice(index, 1);
	next.splice(target, 0, item as string);
	return next;
}
