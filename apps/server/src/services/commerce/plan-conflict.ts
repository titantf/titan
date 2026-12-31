// Two staff members who plan the same day of deals (#6245). The window sends
// both lists, so the later save wiped the picks of the earlier one. Now it
// also says which plan it started from, as the settings forms do
// (./settings-conflict.ts). Used by the daily deals and the daily drop.
import { nowText, sameValue } from "../../lib/unseen-changes";
import { cleanItemName, type StoreItemLean } from "./items";
import { changedMeanwhile } from "./settings-conflict";
import type { ObjectId } from "./types";

interface PlanIds {
	pins: string[];
	skips: string[];
}

export interface StoredPlan {
	pins?: ObjectId[] | null;
	skips?: ObjectId[] | null;
}

/** The two lists, by their title in the window. */
const LISTS = [
	["pins", "Pinned"],
	["skips", "Skipped"],
] as const;

/**
 * Refuses a plan that would replace items the window never showed. Without
 * `seen` (an older page of the site) nothing is checked.
 */
export async function assertPlanSeen({
	day,
	itemsById,
	seen,
	sent,
	stored,
}: {
	day: string;
	itemsById: (ids: string[]) => Promise<Map<string, StoreItemLean>>;
	seen: PlanIds | undefined;
	sent: PlanIds;
	stored: StoredPlan | null;
}): Promise<void> {
	if (!seen) {
		return;
	}
	const held: PlanIds = {
		pins: (stored?.pins ?? []).map(String),
		skips: (stored?.skips ?? []).map(String),
	};
	const unseen = LISTS.filter(([list]) => {
		const opened = seen[list].map((id) => id.toLowerCase());
		return !(
			sameValue(held[list], opened) || sameValue(held[list], sent[list])
		);
	});
	if (unseen.length === 0) {
		return;
	}
	const items = await itemsById([...held.pins, ...held.skips]);
	const nameOf = (id: string) =>
		cleanItemName(items.get(id)?.name ?? "(deleted item)");
	throw changedMeanwhile(
		`The plan of ${day} changed after you opened it`,
		unseen.map(([list, title]) =>
			nowText(title, held[list].map(nameOf).join(", ") || "empty")
		),
		held
	);
}
