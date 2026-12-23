// What the in-game welcome page (`/welcome`) shows, read in one go. Each
// read that fails leaves its part out: the page never shows an empty panel.
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import type { FeatureFlags } from "@hype/contracts/flag-registry";
import type { UpdateCard, UpdatesPage } from "@hype/contracts/updates";
import type { LucideIcon } from "lucide-react";
import type { Route } from "next";

import type { HomeResponse } from "@/components/core/types";
import type { BrowserResponse } from "@/components/servers/types";
import { isNavVisible, type NavItem, navGroups } from "@/config/nav";
import { roleOf } from "@/lib/staff-role";
import type { Me } from "@/lib/types";

export interface WelcomeTile {
	href: Route;
	icon: LucideIcon;
	line: string;
	title: string;
}

export interface WelcomeData {
	/** The signed-in player (the MOTD sign-in), null for a visitor. */
	me: { gems: number; level: number; name: string } | null;
	/** Players signed up, for a visitor; null when the home read failed. */
	registered: number | null;
	servers: BrowserResponse | null;
	/** The API's `servers` switch: off leaves every server figure out. */
	serversOpen: boolean;
	tiles: WelcomeTile[];
	/** The two newest entries of the Updates page. */
	updates: UpdateCard[];
}

export interface WelcomeReads {
	flags: () => Promise<FeatureFlags>;
	home: () => Promise<HomeResponse | null>;
	me: () => Promise<Me | null>;
	servers: () => Promise<BrowserResponse>;
	switches: () => Promise<FeatureSwitches>;
	updates: () => Promise<UpdatesPage | null>;
}

/** How many tiles the page shows: two rows of three. */
export const WELCOME_TILE_COUNT = 6;

/**
 * The pages a tile can lead to, most wanted first, each with one line on
 * what is there. The title and the icon are the site menu's own
 * (config/nav.ts), and a page the menu hides from this viewer (signed out,
 * a flag or a switch off) gets no tile: the next one takes its place.
 */
const TILE_LINES: readonly (readonly [href: string, line: string])[] = [
	["/contracts", "Time left, progress and rewards."],
	["/battlepass", "The rewards of every battle pass."],
	["/shop", "Cosmetics, consumables and more, for credits."],
	["/inventory", "Browse and manage your items."],
	["/leaderboards", "Meet the top players."],
	["/events", "Live, upcoming and past community events."],
	["/forum", "Threads from the community."],
	["/maps", "Every map on our servers, rated by players."],
];

const menuItem = (href: string): NavItem | undefined =>
	navGroups
		.flatMap((group) => group.items)
		.find((item): item is NavItem => !item.external && item.href === href);

export function welcomeTiles(
	viewer: { role?: string | null } | null,
	flags: FeatureFlags & Partial<FeatureSwitches>
): WelcomeTile[] {
	return TILE_LINES.flatMap(([href, line]) => {
		const item = menuItem(href);
		return item && isNavVisible(item, viewer, flags)
			? [{ href: item.href, icon: item.icon, line, title: item.title }]
			: [];
	}).slice(0, WELCOME_TILE_COUNT);
}

async function orNull<T>(read: () => Promise<T | null>): Promise<T | null> {
	try {
		return await read();
	} catch {
		return null;
	}
}

export async function readWelcome(reads: WelcomeReads): Promise<WelcomeData> {
	const meRead = orNull(reads.me);
	const [me, home, servers, updates, flags, switches] = await Promise.all([
		meRead,
		// Only a visitor sees the sign-up count, and the in-game session may not
		// read the home payload (403 SCOPE, apps/server/src/lib/http.ts).
		meRead.then((viewer) => (viewer ? null : orNull(reads.home))),
		orNull(reads.servers),
		orNull(reads.updates),
		reads.flags(),
		reads.switches(),
	]);
	return {
		me: me
			? { gems: me.balances.gems, level: me.level, name: me.user.name }
			: null,
		registered: home?.stats.totalUsers ?? null,
		servers,
		serversOpen: switches.servers,
		tiles: welcomeTiles(me ? { role: roleOf(me) } : null, {
			...flags,
			...switches,
		}),
		updates: (updates?.items ?? []).slice(0, 2),
	};
}
