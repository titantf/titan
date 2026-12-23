// The menus as a player arranged them (issues #569, #849): the same
// `NavLayout` the website saves (packages/contracts nav-layout.ts,
// `GET/PUT /api/me/nav-layout/:surface`). Here: reading one from storage or
// the API, and which of two copies wins. What a layout does to the menus is
// ./nav-places.ts, on the rules the website uses.
import type { NavLayout, NavLayoutSection } from "@hype/contracts/nav-layout";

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
