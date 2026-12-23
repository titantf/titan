import type { Role } from "@hype/auth/role-rank";
import type { FeatureFlagKey } from "@hype/contracts/flag-registry";
import type { LucideIcon } from "lucide-react";
import type { Route } from "next";

import type { NewBadgeId } from "@/lib/new-badges/registry";

export interface NavVisibility {
	/**
	 * Hidden for a player who said they are under 18 (the arcade's 18+ rule,
	 * `isMinor` in @hype/contracts/age).
	 */
	adultOnly?: true;
	/** Hidden unless signed in. */
	auth?: boolean;
	/** Hidden while this feature flag is off (`GET /api/core/flags`). */
	flag?: FeatureFlagKey;
	/** Hidden unless the user has at least this role (implies `auth`). */
	minRole?: Role;
	/** Hidden once signed in (a page that sends signed-in viewers elsewhere). */
	signedOut?: boolean;
}

export interface NavChild extends NavVisibility {
	href: Route;
	/** Extra words for the command palette. */
	keywords?: string[];
	/**
	 * Pages that show under this one while it or one of them is open (the
	 * Community tab's Stats and Events, main-tabs.ts).
	 */
	pages?: NavChild[];
	/**
	 * Only the command palette lists it: out of the rail, its flyouts and the
	 * phone drawer (#1334). Its page still lights up its parent row, and the
	 * page that leads there keeps its own link (the Shop's cart button).
	 */
	paletteOnly?: true;
	title: string;
}

export interface NavItem extends NavVisibility {
	/**
	 * Pages below this address that are rows of their own (Giveaways, below
	 * /arcade): they light up their own row, not this one.
	 */
	apart?: readonly Route[];
	children?: NavChild[];
	/** Not a route of this app (see ExternalNavItem). */
	external?: false;
	href: Route;
	icon: LucideIcon;
	keywords?: string[];
	/**
	 * Marks the section as new: a "New" badge on its row until the viewer
	 * opens it (an id of lib/new-badges/registry.ts, whose section is `href`).
	 */
	newBadge?: NewBadgeId;
	title: string;
}

/**
 * An entry that is not a route of this app. One of our own hosts (titan.tf
 * subdomains) loads in the same tab; only a third-party address opens a new
 * tab with an outside-link icon (lib/own-site.ts).
 */
export interface ExternalNavItem extends NavVisibility {
	children?: undefined;
	external: true;
	href: string;
	icon: LucideIcon;
	keywords?: string[];
	title: string;
}

export type NavEntry = NavItem | ExternalNavItem;

export interface NavGroup {
	items: NavEntry[];
	title: string;
}

/** A page link outside the sidebar (the site footer), named by the catalog. */
export interface NavLink extends NavVisibility {
	external: boolean;
	href: string;
	title: string;
}
