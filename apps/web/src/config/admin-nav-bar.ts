import type { FeatureFlags } from "@hype/contracts/flag-registry";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";
import type { StaffQueues } from "@hype/contracts/staff-queues";
import type { Route } from "next";
import type { AdminNavGroup } from "./admin-nav";
import { activeAdminHref, visibleAdminNavGroups } from "./admin-nav";

/**
 * The staff console's phone bar (below `md`, components/admin/
 * admin-bottom-tabs.tsx), built from the sidebar's own sections in
 * admin-nav.ts: no list of its own, so a section or page the role may not
 * open is missing from the bar exactly as from the sidebar.
 */

/** Slots in the bar, More included. */
export const ADMIN_BAR_SLOTS = 5;

export interface AdminBar {
	/** Sections behind More, in sidebar order (moreSheetSections lists them). */
	more: AdminNavGroup[];
	/** Sections with a slot of their own, in sidebar order. */
	tabs: AdminNavGroup[];
}

/**
 * The bar for `role`. Five sections or fewer, one page each, take a slot
 * each. Otherwise the sections marked `tab` take four slots (topped up in
 * sidebar order when the role sees fewer of them) and More holds the rest.
 */
export function adminBar(
	role: string | null | undefined,
	flags: FeatureFlags = defaultFeatureFlags()
): AdminBar {
	const groups = visibleAdminNavGroups(role, flags);
	if (
		groups.length <= ADMIN_BAR_SLOTS &&
		groups.every((g) => g.items.length === 1)
	) {
		return { more: [], tabs: groups };
	}
	const room = ADMIN_BAR_SLOTS - 1;
	const marked = groups.filter((g) => g.tab).slice(0, room);
	const fill = groups
		.filter((g) => !marked.includes(g))
		.slice(0, room - marked.length);
	const tabs = groups.filter((g) => marked.includes(g) || fill.includes(g));
	return { more: groups.filter((g) => !tabs.includes(g)), tabs };
}

/**
 * What the More sheet lists: the sections behind More, then each bar
 * section that has pages besides the one its tab opens, so every page of
 * the sidebar is one or two taps away on a phone.
 */
export function moreSheetSections(bar: AdminBar): AdminNavGroup[] {
	return [...bar.more, ...bar.tabs.filter((g) => g.items.length > 1)];
}

/** Where a section's tab goes: its first page the role may open. */
export function sectionHref(group: AdminNavGroup): Route {
	const [first] = group.items;
	if (!first) {
		throw new Error(`Admin nav section "${group.title}" has no pages`);
	}
	return first.href;
}

/**
 * The section of the page at `pathname`, among `groups`: the one holding
 * the sidebar's active entry, so /admin/users/123 is People and
 * /admin/servers/logs is Servers. Null on a page outside them.
 */
export function activeAdminSection(
	pathname: string,
	groups: AdminNavGroup[]
): string | null {
	const href = activeAdminHref(pathname);
	if (!href) {
		return null;
	}
	const group = groups.find((g) => g.items.some((i) => i.href === href));
	return group?.title ?? null;
}

/** Items waiting across the sections' queues (0 while the counts load). */
export function waitingIn(
	groups: AdminNavGroup[],
	queues: StaffQueues | undefined
): number {
	let total = 0;
	for (const group of groups) {
		for (const item of group.items) {
			total += item.queue ? (queues?.[item.queue] ?? 0) : 0;
		}
	}
	return total;
}
