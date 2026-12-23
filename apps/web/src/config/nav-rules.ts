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

import type { NavChild, NavEntry, NavItem, NavVisibility } from "./nav-types";

/**
 * What an entry's visibility depends on besides the viewer's role (useFlags):
 * feature flags, env switches, and `minor` for a player who said they are
 * under 18.
 */
export type NavFlags = FeatureFlags &
	Partial<FeatureSwitches> & { minor?: boolean };

/**
 * Whether a nav entry is visible to this viewer (`null` when signed out) with
 * these feature flags (registry defaults until the flags have loaded) and
 * env switches (useFlags): an entry under a section the API holds off (for
 * example /factions while factions are off) is hidden, and a missing switch
 * counts as off. An `adultOnly` entry is hidden while `minor` is true.
 */
export const isNavVisible = (
	item: NavVisibility & { href: string },
	viewer: { role?: string | null } | null | undefined,
	flags: NavFlags = defaultFeatureFlags()
): boolean => {
	if (item.flag && !flags[item.flag]) {
		return false;
	}
	if (item.adultOnly && flags.minor) {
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

/** True on the child's own pages and on the visible pages under it, at any
 *  depth (#893). */
export const isChildOpen = (
	child: NavChild,
	pathname: string,
	viewer: { role?: string | null } | null | undefined,
	flags?: NavFlags
): boolean =>
	isNavVisible(child, viewer, flags) &&
	(isActivePath(pathname, child.href) ||
		(child.pages ?? []).some((page) =>
			isChildOpen(page, pathname, viewer, flags)
		));

/**
 * True on the entry's own pages, its visible sub-pages included, but not on
 * a page below its address that is a row of its own (`apart`).
 */
export const isInSection = (
	item: NavItem,
	pathname: string,
	viewer: { role?: string | null } | null | undefined,
	flags?: NavFlags
): boolean =>
	!(item.apart ?? []).some((href) => isActivePath(pathname, href)) &&
	(isActivePath(pathname, item.href) ||
		(item.children ?? []).some((child) =>
			isChildOpen(child, pathname, viewer, flags)
		));

/** Entries that are app routes (no external links). */
export const internalItems = (items: NavEntry[]): NavItem[] =>
	items.filter((item): item is NavItem => !item.external);

/** True when `pathname` is `href` or below it ("/" only matches exactly). */
export const isActivePath = (pathname: string, href: string): boolean =>
	href === "/"
		? pathname === "/"
		: pathname === href || pathname.startsWith(`${href}/`);

/**
 * isActivePath for a menu entry that may be a tab inside a page
 * (`/market?tab=tf2`): that one is open while the address (`search`, its
 * query) has the same params.
 */
export const isOpenHref = (
	pathname: string,
	search: string,
	href: string
): boolean => {
	const at = href.indexOf("?");
	if (at < 0) {
		return isActivePath(pathname, href);
	}
	const params = new URLSearchParams(search);
	return (
		pathname === href.slice(0, at) &&
		[...new URLSearchParams(href.slice(at + 1))].every(
			([key, value]) => params.get(key) === value
		)
	);
};
