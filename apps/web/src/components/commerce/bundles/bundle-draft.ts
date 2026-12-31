// The staff form of a bundle as typed, and what the server takes (#314).
import {
	type AdminBundle,
	BUNDLE_LIMITS,
	type BundleEdit,
	type BundleInput,
	type BundleItemRow,
	bundleInputSchema,
} from "@hype/contracts/shop-bundles";

import { changedFields } from "@/lib/changed-fields";
import { seenFields } from "@/lib/edit-conflict";

import { parseCents, parseWhole } from "../admin-console/staff-fields";

export interface DraftItem extends BundleItemRow {
	/** As typed. */
	quantity: string;
}

export interface BundleDraft {
	active: boolean;
	description: string;
	items: DraftItem[];
	name: string;
	/** Credits as typed: "120.00". */
	price: string;
}

export const draftOf = (bundle: AdminBundle | null): BundleDraft =>
	bundle
		? {
				active: bundle.active,
				description: bundle.description,
				items: bundle.items.map((item) => ({
					...item,
					quantity: String(item.quantity),
				})),
				name: bundle.name,
				price: (bundle.price / 100).toFixed(2),
			}
		: { active: false, description: "", items: [], name: "", price: "" };

const unitsOf = ({ quantity }: DraftItem): number => parseWhole(quantity) ?? 0;

/** What the items cost one by one today, in cents. */
export const draftFullPrice = ({ items }: BundleDraft): number =>
	items.reduce((sum, item) => sum + (item.price ?? 0) * unitsOf(item), 0);

function itemsProblem(items: DraftItem[]): string | null {
	const units = items.map(unitsOf);
	if (items.length === 0) {
		return "Add at least one item.";
	}
	if (units.includes(0)) {
		return "Enter a whole number from 1 for every item.";
	}
	return units.reduce((sum, count) => sum + count, 0) > BUNDLE_LIMITS.units
		? `A bundle holds ${BUNDLE_LIMITS.units} items at most.`
		: null;
}

/** What is wrong, by field; null where all is well. */
export function draftProblems(draft: BundleDraft) {
	const cents = parseCents(draft.price);
	const name = draft.name.trim().length;
	return {
		description:
			draft.description.trim().length > BUNDLE_LIMITS.description
				? `Use ${BUNDLE_LIMITS.description} characters at most.`
				: null,
		items: itemsProblem(draft.items),
		name:
			name < 3 || name > BUNDLE_LIMITS.name
				? `Use 3 to ${BUNDLE_LIMITS.name} characters.`
				: null,
		price: cents ? null : "Enter a price in credits, like 120.00.",
	};
}

/** The draft in the server's fields, not checked yet. */
export const fieldsOf = (draft: BundleDraft): Partial<BundleInput> => ({
	active: draft.active,
	description: draft.description,
	items: draft.items.map((item) => ({
		itemId: item.id,
		quantity: unitsOf(item),
	})),
	name: draft.name,
	price: parseCents(draft.price),
});

/** The draft as the server takes it, or null while something is wrong. */
export function bundleInputOf(draft: BundleDraft): BundleInput | null {
	const input = bundleInputSchema.safeParse(fieldsOf(draft));
	return input.success ? input.data : null;
}

/**
 * What changed since the form opened with the values `opened`, and those
 * values as `seen`: the server refuses the save when somebody else changed one
 * of them meanwhile (#5850). {} when nothing changed; null as above.
 */
export function bundleEditOf(
	draft: BundleDraft,
	opened: Partial<BundleInput>
): BundleEdit | null {
	const input = bundleInputOf(draft);
	if (!input) {
		return null;
	}
	const changed = changedFields<BundleInput>(input, opened);
	return Object.keys(changed).length === 0
		? {}
		: { ...changed, seen: seenFields<BundleInput>(changed, opened) };
}
