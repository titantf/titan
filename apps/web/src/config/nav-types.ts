import type { Role } from "@hype/auth/role-rank";
import type { FeatureFlagKey } from "@hype/contracts/flag-keys";
import type { LucideIcon } from "lucide-react";
import type { Route } from "next";

export interface NavVisibility {
	/**
	 * Hidden for a player who said they are under 18 (the arcade's 18+ rule,
	 * `isMinor` in @hype/contracts/age).
	 */
	adultOnly?: true;
	/** Hidden unless signed in. */
	auth?: boolean;
	/**
	 * Hidden while this feature flag is off (`GET /api/core/flags`); with
	 * several, while all of them are.
	 */
	flag?: FeatureFlagKey | readonly FeatureFlagKey[];
	/** Hidden unless the user has at least this role (implies `auth`). */
	minRole?: Role;
	/** Hidden once signed in (a page that sends signed-in viewers elsewhere). */
	signedOut?: boolean;
}

/** A row a player can arrange (#849), wherever it is in the menus. */
interface NavPlaced extends NavVisibility {
	/**
	 * Pages below this address that are rows of their own (Giveaways, below
	 * /arcade): they light up their own row, not this one.
	 */
	apart?: readonly string[];
	/** Every row has one: any subitem can become a main item. */
	icon: LucideIcon;
	/**
	 * The name a saved layout knows this row by, where it is not the address
	 * (nav-places.ts `entryId`). It never changes, the address may.
	 */
	id?: string;
	/** Its name away from the section it starts in ("Contract market"). */
	longTitle?: string;
	/** Opens a page of another row (Personalize): only that row lights up. */
	shortcut?: true;
	/** Its name in the tabs over its section ("Overview" for the Bank). */
	tabTitle?: string;
}

export interface NavChild extends NavPlaced {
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

export interface NavItem extends NavPlaced {
	children?: NavChild[];
	/** Not a route of this app (see ExternalNavItem). */
	external?: false;
	href: Route;
	keywords?: string[];
	title: string;
}

/**
 * An entry that is not a route of this app. One of our own hosts (titan.tf
 * subdomains) loads in the same tab; only a third-party address opens a new
 * tab with an outside-link icon (lib/own-site.ts).
 */
export interface ExternalNavItem extends NavPlaced {
	children?: undefined;
	external: true;
	href: string;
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
	/** The name a saved layout knows it by (NavPlaced `id`). */
	id?: string;
	title: string;
}
