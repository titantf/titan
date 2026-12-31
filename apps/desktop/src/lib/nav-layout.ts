// The menus as a player arranged them (issues #569, #849): the same
// `NavLayout` the website saves (packages/contracts nav-layout.ts,
// `GET/PUT /api/me/nav-layout/:surface`). Here: reading one from storage or
// the API, whose it is, and which of two copies wins. What a layout does to
// the menus is ./nav-places.ts, on the rules the website uses.
import type { NavLayout, NavLayoutSection } from "@hype/contracts/nav-layout";

/** Limits a stored or downloaded layout must stay within (junk is dropped, not shown). */
const MAX_SECTIONS = 64;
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

/** The layout kept on this PC. */
export interface SavedNav {
	layout: NavLayout;
	/** The account it belongs to; null when made signed out or by an older launcher. */
	owner: string | null;
}

/** The layout from storage with its owner beside it, or null when it isn't one. */
export function parseSavedNav(value: unknown): SavedNav | null {
	const layout = parseNavLayout(value);
	if (!layout) {
		return null;
	}
	const { owner } = value as Record<string, unknown>;
	return { layout, owner: isId(owner) ? owner : null };
}

/**
 * What to do when the account's copy comes in, as on the website (its
 * lib/nav-layout.ts): `take` it, `push` ours, or `keep` both as they are. The
 * newer one wins; another account's layout on this PC never does.
 */
export function settleNav(
	saved: SavedNav | null,
	account: NavLayout | null,
	owner: string
): "keep" | "push" | "take" {
	if (saved && saved.owner !== null && saved.owner !== owner) {
		return "take";
	}
	if (!saved) {
		return account ? "take" : "keep";
	}
	if (!account) {
		return "push";
	}
	const ours = Date.parse(saved.layout.updatedAt);
	const theirs = Date.parse(account.updatedAt);
	if (ours === theirs) {
		return "keep";
	}
	return ours > theirs ? "push" : "take";
}
