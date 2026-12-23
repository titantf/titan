import { CalendarIcon } from "lucide-react";

import type { NavItem } from "./nav-types";

/** The Events row of `navGroups` (nav-groups.ts) with the pages under it. */
export const eventsNavItem: NavItem = {
	children: [
		// First the tabs of the events pages, in their order (#1334,
		// events-nav-items.ts), then the pages without a tab.
		{ auth: true, href: "/events/my", title: "My events" },
		{
			auth: true,
			href: "/events/participated",
			title: "Participated",
		},
		{ href: "/calendar", title: "Calendar" },
		{ href: "/raids", title: "Raids" },
		{
			href: "/events/seasonal",
			keywords: ["halloween", "smissmas", "lunar new year"],
			title: "Seasonal events",
		},
		// Both have a row of their own in the main menu while they run
		// (lib/festive-nav.ts); the rest of the year Seasonal events links them.
		{
			href: "/advent",
			keywords: ["christmas", "december", "doors"],
			paletteOnly: true,
			title: "Advent Calendar",
		},
		{
			href: "/secret-santa",
			keywords: ["christmas", "gift exchange"],
			paletteOnly: true,
			title: "Secret Santa",
		},
		{ href: "/thanks", keywords: ["thank you"], title: "2026 Gathering" },
		{ auth: true, href: "/events/new", title: "New event" },
	],
	href: "/events",
	icon: CalendarIcon,
	title: "Events",
};
