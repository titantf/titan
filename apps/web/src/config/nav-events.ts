import {
	CalendarCheckIcon,
	CalendarDaysIcon,
	CalendarHeartIcon,
	CalendarIcon,
	CalendarPlusIcon,
	GiftIcon,
	HeartHandshakeIcon,
	SnowflakeIcon,
	SwordsIcon,
	TreePineIcon,
	UnfoldHorizontalIcon,
	WalletCardsIcon,
} from "lucide-react";

import type { NavItem } from "./nav-types";

/** The Events row of `navGroups` (nav-groups.ts) with the pages under it. */
export const eventsNavItem: NavItem = {
	children: [
		// First the tabs of the events pages, in their order (#1334,
		// events-nav-items.ts), then the pages without a tab.
		{
			auth: true,
			href: "/events/my",
			icon: CalendarHeartIcon,
			title: "My events",
		},
		{
			auth: true,
			href: "/events/participated",
			icon: CalendarCheckIcon,
			title: "Participated",
		},
		{ href: "/calendar", icon: CalendarDaysIcon, title: "Calendar" },
		{ href: "/raids", icon: SwordsIcon, title: "Raids" },
		{
			href: "/events/seasonal",
			icon: SnowflakeIcon,
			keywords: ["halloween", "smissmas", "lunar new year"],
			title: "Seasonal events",
		},
		// These have a row of their own in the main menu while they run
		// (festive-nav.tsx); the rest of the year Seasonal events links them.
		{
			href: "/advent",
			icon: TreePineIcon,
			keywords: ["advent", "christmas", "december", "doors"],
			paletteOnly: true,
			title: "Advent Calendar",
		},
		{
			href: "/secret-santa",
			icon: GiftIcon,
			keywords: ["christmas", "gift exchange"],
			paletteOnly: true,
			title: "Secret Santa",
		},
		// The events page links it while an event runs.
		{
			href: "/black-vs-white",
			icon: UnfoldHorizontalIcon,
			keywords: ["tug of war", "rope", "side"],
			paletteOnly: true,
			title: "Black vs White",
		},
		{
			href: "/hunt",
			icon: WalletCardsIcon,
			keywords: ["scavenger hunt", "hidden cards", "clues"],
			paletteOnly: true,
			title: "The Hunt",
		},
		{
			href: "/thanks",
			icon: HeartHandshakeIcon,
			keywords: ["thank you"],
			title: "2026 Gathering",
		},
		{
			auth: true,
			href: "/events/new",
			icon: CalendarPlusIcon,
			title: "New event",
		},
	],
	href: "/events",
	icon: CalendarIcon,
	title: "Events",
};
