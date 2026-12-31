// Picks a form kept while the player was away (#6164): a copy that was sold,
// traded or favourited since then is still picked, but it cannot go any more.

import type { PickerItem } from "./model";

export interface LostPick {
	item: PickerItem;
	reason: string;
}

/**
 * The picks that cannot go now, each with the reason. `items` is the loaded
 * list; undefined while it loads or when it failed, and then nothing is said.
 */
export function lostPicks(
	picked: readonly PickerItem[],
	items: readonly PickerItem[] | undefined
): LostPick[] {
	if (!items || picked.length === 0) {
		return [];
	}
	const byId = new Map(items.map((item) => [item.id, item]));
	return picked.flatMap((item) => {
		const now = byId.get(item.id);
		if (!now) {
			return [{ item, reason: "No longer in your inventory." }];
		}
		return now.blocked ? [{ item, reason: now.blocked }] : [];
	});
}
