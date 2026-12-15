// Rules read off a menu entry: who sees it, and which one is open. The
// entries themselves are in nav.ts, which re-exports these.

import { hasRole } from "@hype/auth/role-rank";
import {
	type FeatureSwitches,
	isHeldOffHref,
} from "@hype/contracts/feature-switches";
import {
	defaultFeatureFlags,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";

import type { NavEntry, NavItem, NavVisibility } from "./nav-types";

/**
 * Whether a nav entry is visible to this viewer (`null` when signed out) with
 * these feature flags (registry defaults until the flags have loaded) and
 * env switches (useFlags): an entry under a section the API holds off (for
 * example /guilds while guilds are off) is hidden, and a missing switch
 * counts as off.
 */
export const isNavVisible = (
	item: NavVisibility & { href: string },
	viewer: { role?: string | null } | null | undefined,
	flags: FeatureFlags & Partial<FeatureSwitches> = defaultFeatureFlags()
): boolean => {
	if (item.flag && !flags[item.flag]) {
		return false;
	}
	if (isHeldOffHref(item.href, flags)) {
		return false;
	}
	if (item.minRole) {
		return Boolean(viewer && hasRole(viewer.role, item.minRole));
	}
	if (item.signedOut) {
		return !viewer;
	}
	return !item.auth || Boolean(viewer);
};

/** True on the entry's own pages, its visible sub-pages included. */
export const isInSection = (
	item: NavItem,
	pathname: string,
	viewer: { role?: string | null } | null | undefined,
	flags?: FeatureFlags & Partial<FeatureSwitches>
): boolean =>
	isActivePath(pathname, item.href) ||
	(item.children ?? []).some(
		(child) =>
			isNavVisible(child, viewer, flags) && isActivePath(pathname, child.href)
	);

/** Entries that are app routes (no external links). */
export const internalItems = (items: NavEntry[]): NavItem[] =>
	items.filter((item): item is NavItem => !item.external);

/** True when `pathname` is `href` or below it ("/" only matches exactly). */
export const isActivePath = (pathname: string, href: string): boolean =>
	href === "/"
		? pathname === "/"
		: pathname === href || pathname.startsWith(`${href}/`);
