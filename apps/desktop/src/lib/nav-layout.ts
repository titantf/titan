// The sidebar layout a player chose (issue #569): order and hidden items per
// section, the same `NavLayout` the website saves (packages/contracts
// nav-layout.ts, `GET/PUT/DELETE /api/me/nav-layout/:surface`). Pure rules,
// unit tested: how a saved layout meets the items this build has, and the
// edits Customise mode makes.
//
// Forward compatible both ways: ids this build doesn't know (an item from a
// newer launcher) are kept in the saved order where they were, and items the
// saved order lacks (one added since, e.g. Home or HUD) show in their default
// spot.

export interface NavLayoutSection {
	hidden: string[];
	id: string;
	order: string[];
}

export interface NavLayout {
	sections: NavLayoutSection[];
	updatedAt: string;
	version: 1;
}

/** A section as this build ships it: its id and its items in default order. */
export interface NavDefaults {
	id: string;
	items: readonly string[];
}

/** Limits a stored or downloaded layout must stay within (junk is dropped, not shown). */
const MAX_SECTIONS = 16;
const MAX_ITEMS = 64;
const MAX_ID = 64;

const isId = (id: unknown): id is string =>
	typeof id === "string" && id.length > 0 && id.length <= MAX_ID;

const ids = (value: unknown): string[] | null =>
	Array.isArray(value) && value.length <= MAX_ITEMS && value.every(isId)
		? [...new Set(value as string[])]
		: null;

/** A NavLayout from storage or the API, or null when it isn't one. */
export function parseNavLayout(value: unknown): NavLayout | null {
	if (!value || typeof value !== "object") {
		return null;
	}
	const { sections, updatedAt, version } = value as Record<string, unknown>;
	if (
		version !== 1 ||
		typeof updatedAt !== "string" ||
		Number.isNaN(Date.parse(updatedAt)) ||
		!Array.isArray(sections) ||
		sections.length > MAX_SECTIONS
	) {
		return null;
	}
	const parsed: NavLayoutSection[] = [];
	for (const section of sections as unknown[]) {
		if (!section || typeof section !== "object") {
			return null;
		}
		const { hidden, id, order } = section as Record<string, unknown>;
		const orderIds = ids(order);
		const hiddenIds = ids(hidden);
		if (!(isId(id) && orderIds && hiddenIds)) {
			return null;
		}
		parsed.push({ hidden: hiddenIds, id, order: orderIds });
	}
	return { sections: parsed, updatedAt, version: 1 };
}

/**
 * The known items in display order: the saved order (ids this build lacks
 * skipped), then each missing item put back after its default predecessor,
 * or before its default successor when it has none placed.
 */
export function resolveOrder(
	defaults: readonly string[],
	saved: readonly string[] | undefined
): string[] {
	const known = new Set(defaults);
	const order = (saved ?? []).filter((id) => known.has(id));
	for (const [index, id] of defaults.entries()) {
		if (order.includes(id)) {
			continue;
		}
		const before = defaults
			.slice(0, index)
			.findLast((other) => order.includes(other));
		if (before !== undefined) {
			order.splice(order.indexOf(before) + 1, 0, id);
			continue;
		}
		const after = defaults.slice(index + 1).find((o) => order.includes(o));
		order.splice(
			after === undefined ? order.length : order.indexOf(after),
			0,
			id
		);
	}
	return order;
}

/**
 * The order to save: `known` (the new display order) with every id this
 * build doesn't know put back after the id it followed in `previous`.
 */
function keepUnknown(
	previous: readonly string[],
	known: readonly string[],
	defaults: readonly string[]
): string[] {
	const out = [...known];
	const isKnown = new Set(defaults);
	for (const [index, id] of previous.entries()) {
		if (isKnown.has(id)) {
			continue;
		}
		const after = previous.slice(0, index).findLast((o) => out.includes(o));
		out.splice(after === undefined ? 0 : out.indexOf(after) + 1, 0, id);
	}
	return out;
}

export interface NavItemView {
	hidden: boolean;
	id: string;
	/** Settings and the page on screen: never hidden. */
	locked: boolean;
}

/** Items that can never be hidden, so nobody locks themselves out. */
export const ALWAYS_SHOWN: ReadonlySet<string> = new Set(["settings"]);

export const isLocked = (id: string, current: string) =>
	ALWAYS_SHOWN.has(id) || id === current;

/** Every known item of a section in display order, with its hidden flag (Customise mode shows them all). */
export function sectionItems(
	defaults: NavDefaults,
	layout: NavLayout | null,
	current: string
): NavItemView[] {
	const saved = layout?.sections.find((s) => s.id === defaults.id);
	const hidden = new Set(saved?.hidden);
	return resolveOrder(defaults.items, saved?.order).map((id) => {
		const locked = isLocked(id, current);
		return { hidden: hidden.has(id) && !locked, id, locked };
	});
}

/** The items the sidebar shows: hidden ones left out, locked ones always in. */
export const visibleItems = (
	defaults: NavDefaults,
	layout: NavLayout | null,
	current: string
) =>
	sectionItems(defaults, layout, current)
		.filter((item) => !item.hidden)
		.map((item) => item.id);

function withSection(
	layout: NavLayout | null,
	defaults: NavDefaults,
	edit: (section: NavLayoutSection, order: string[]) => NavLayoutSection,
	now: Date
): NavLayout {
	const sections = layout?.sections ?? [];
	const saved = sections.find((s) => s.id === defaults.id) ?? {
		hidden: [],
		id: defaults.id,
		order: [],
	};
	const next = edit(saved, resolveOrder(defaults.items, saved.order));
	const others = sections.filter((s) => s.id !== defaults.id);
	return {
		sections: [...others, next],
		updatedAt: now.toISOString(),
		version: 1,
	};
}

/** Moves `id` to `to` (an index into the section's display order). */
export function moveTo(
	layout: NavLayout | null,
	defaults: NavDefaults,
	id: string,
	to: number,
	now = new Date()
): NavLayout {
	return withSection(
		layout,
		defaults,
		(section, order) => {
			const from = order.indexOf(id);
			if (from < 0) {
				return section;
			}
			const next = order.filter((other) => other !== id);
			next.splice(Math.max(0, Math.min(to, next.length)), 0, id);
			return {
				...section,
				order: keepUnknown(section.order, next, defaults.items),
			};
		},
		now
	);
}

/**
 * Moves `id` one visible step up (-1) or down (+1): past the next item the
 * sidebar shows, so hidden items in between don't make a move look stuck.
 * The layout comes back unchanged at either end.
 */
export function moveBy(
	layout: NavLayout | null,
	defaults: NavDefaults,
	id: string,
	delta: -1 | 1,
	current: string,
	now = new Date()
): NavLayout | null {
	const items = sectionItems(defaults, layout, current);
	const visible = items.filter((item) => !item.hidden).map((item) => item.id);
	const neighbour = visible[visible.indexOf(id) + delta];
	if (neighbour === undefined) {
		return layout;
	}
	// moveTo takes `id` out first, so the neighbour's index is where it lands
	// on either side of it.
	const order = items.map((item) => item.id);
	return moveTo(layout, defaults, id, order.indexOf(neighbour), now);
}

/** Hides or shows `id`; locked items (Settings, the current page) are never hidden. */
export function setHidden(
	layout: NavLayout | null,
	defaults: NavDefaults,
	id: string,
	hide: boolean,
	current: string,
	now = new Date()
): NavLayout {
	return withSection(
		layout,
		defaults,
		(section, order) => {
			const hidden = new Set(section.hidden);
			if (hide && !isLocked(id, current)) {
				hidden.add(id);
			} else {
				hidden.delete(id);
			}
			return {
				...section,
				hidden: [...hidden],
				order: keepUnknown(section.order, order, defaults.items),
			};
		},
		now
	);
}

/** True when the layout shows every section exactly as the build ships it. */
export function isDefaultLayout(
	layout: NavLayout | null,
	all: readonly NavDefaults[]
): boolean {
	if (!layout) {
		return true;
	}
	return all.every((defaults) => {
		const saved = layout.sections.find((s) => s.id === defaults.id);
		const order = resolveOrder(defaults.items, saved?.order);
		const known = new Set(defaults.items);
		return (
			order.every((id, i) => id === defaults.items[i]) &&
			!saved?.hidden.some((id) => known.has(id))
		);
	});
}

/**
 * Which copy wins when the launcher's and the account's differ: the one
 * saved last. A missing copy loses to any saved one.
 */
export function newerLayout(
	local: NavLayout | null,
	remote: NavLayout | null
): "local" | "remote" | "same" {
	if (!(local || remote)) {
		return "same";
	}
	if (!remote) {
		return "local";
	}
	if (!local) {
		return "remote";
	}
	const a = Date.parse(local.updatedAt);
	const b = Date.parse(remote.updatedAt);
	if (a === b) {
		return "same";
	}
	return a > b ? "local" : "remote";
}

/**
 * Where a dragged row lands among the others: `middles` are the other rows'
 * middle heights from top to bottom, `y` the dragged row's own middle.
 */
export const dropIndex = (middles: readonly number[], y: number) =>
	middles.filter((middle) => middle < y).length;
