// Sidebar layouts (./nav-layout) against a client's own items: where each
// item goes, which ones show, and the edits of the Customise mode. Pure and
// import-free (types only), so the site and the launcher share the rules.
//
// Rules: an item missing from the saved order goes to its default spot (just
// after the item it follows by default); an id the client does not know is
// kept in the saved order, so a newer client's items survive, but not shown;
// a locked item (Settings, the current page's) shows even when hidden.

import type { NavLayout, NavLayoutSection } from "./nav-layout";

/**
 * The full order of a section: the saved ids (known or not) with every
 * default item that is missing placed after its default predecessor, or
 * before its default successor, or at the end.
 */
export function mergeOrder(
	defaults: readonly string[],
	saved: readonly string[] = []
): string[] {
	const out = [...new Set(saved)];
	const placed = new Set(out);
	defaults.forEach((id, index) => {
		if (placed.has(id)) {
			return;
		}
		let at = -1;
		for (let i = index - 1; i >= 0 && at < 0; i -= 1) {
			const before = out.indexOf(defaults[i] as string);
			at = before < 0 ? -1 : before + 1;
		}
		for (let i = index + 1; i < defaults.length && at < 0; i += 1) {
			at = out.indexOf(defaults[i] as string);
		}
		out.splice(at < 0 ? out.length : at, 0, id);
		placed.add(id);
	});
	return out;
}

export interface ArrangedSection {
	/** Every known item in the player's order, hidden ones included. */
	all: string[];
	/** Known items the player hid (locked ones never). */
	hidden: string[];
	/** Known items that show, in order. */
	shown: string[];
}

/** One section of a saved layout, or undefined when it has none. */
export const sectionOf = (
	layout: NavLayout | null | undefined,
	sectionId: string
): NavLayoutSection | undefined =>
	layout?.sections.find((section) => section.id === sectionId);

/**
 * A section's items as the sidebar shows them. `items` are the ids this
 * client shows in the section, in their default order; ids the viewer may not
 * see are left out by the caller.
 */
export function arrangeSection(
	items: readonly string[],
	section: NavLayoutSection | undefined,
	locked: ReadonlySet<string> = new Set()
): ArrangedSection {
	const known = new Set(items);
	const all = mergeOrder(items, section?.order).filter((id) => known.has(id));
	const hiddenIds = new Set(section?.hidden);
	const hidden = all.filter((id) => hiddenIds.has(id) && !locked.has(id));
	const hide = new Set(hidden);
	return { all, hidden, shown: all.filter((id) => !hide.has(id)) };
}

/** The layout with one section replaced (added when missing), stamped `now`. */
function withSection(
	layout: NavLayout | null,
	sectionId: string,
	update: (section: NavLayoutSection) => NavLayoutSection,
	now: Date
): NavLayout {
	const sections = layout?.sections ?? [];
	const current = sectionOf(layout, sectionId) ?? {
		hidden: [],
		id: sectionId,
		order: [],
	};
	const next = update(current);
	return {
		sections: sections.some((s) => s.id === sectionId)
			? sections.map((s) => (s.id === sectionId ? next : s))
			: [...sections, next],
		updatedAt: now.toISOString(),
		version: 1,
	};
}

export interface MoveInput {
	/** Every id of the section in default order (`mergeOrder` keeps unknown saved ones). */
	defaults: readonly string[];
	id: string;
	now?: Date;
	place: "before" | "after";
	sectionId: string;
	target: string;
}

/** Moves `id` just before or after `target` in its section. */
export function moveItem(
	layout: NavLayout | null,
	{ defaults, id, now = new Date(), place, sectionId, target }: MoveInput
): NavLayout | null {
	if (id === target) {
		return layout;
	}
	return withSection(
		layout,
		sectionId,
		(section) => {
			const order = mergeOrder(defaults, section.order).filter((x) => x !== id);
			const at = order.indexOf(target);
			if (at < 0) {
				return section;
			}
			order.splice(place === "before" ? at : at + 1, 0, id);
			return { ...section, order };
		},
		now
	);
}

/**
 * Moves `id` one step up (-1) or down (1) among `among`, the ids the player
 * sees in that list; unchanged at either end.
 */
export function stepItem(
	layout: NavLayout | null,
	input: {
		among: readonly string[];
		defaults: readonly string[];
		id: string;
		now?: Date;
		sectionId: string;
		step: -1 | 1;
	}
): NavLayout | null {
	const index = input.among.indexOf(input.id);
	const target = input.among[index + input.step];
	if (index < 0 || target === undefined) {
		return layout;
	}
	return moveItem(layout, {
		...input,
		place: input.step < 0 ? "before" : "after",
		target,
	});
}

/** Hides or shows `id`. A locked item cannot be hidden. */
export function setHidden(
	layout: NavLayout | null,
	input: {
		hidden: boolean;
		id: string;
		locked?: ReadonlySet<string>;
		now?: Date;
		sectionId: string;
	}
): NavLayout | null {
	const { hidden, id, locked, now = new Date(), sectionId } = input;
	if (hidden && locked?.has(id)) {
		return layout;
	}
	const already = sectionOf(layout, sectionId)?.hidden.includes(id) ?? false;
	if (already === hidden) {
		return layout;
	}
	return withSection(
		layout,
		sectionId,
		(section) => ({
			...section,
			hidden: hidden
				? [...section.hidden, id]
				: section.hidden.filter((x) => x !== id),
		}),
		now
	);
}

/** Whether a layout changes nothing for these sections (default items, in order). */
export function isDefaultLayout(
	layout: NavLayout | null,
	sections: Readonly<Record<string, readonly string[]>>
): boolean {
	return Object.entries(sections).every(([sectionId, items]) => {
		const arranged = arrangeSection(items, sectionOf(layout, sectionId));
		return (
			arranged.hidden.length === 0 &&
			arranged.all.every((id, index) => id === items[index])
		);
	});
}
