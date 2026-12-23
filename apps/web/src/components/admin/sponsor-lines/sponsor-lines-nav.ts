import { BadgeDollarSignIcon } from "lucide-react";

import type { AdminNavItem } from "@/config/admin-nav";

/**
 * The staff nav entry of the sponsor line in chat (#99), under Announcements.
 * Plain data with no client code, so server components can read the nav too.
 */
export const SPONSOR_LINES_NAV_ITEM: AdminNavItem = {
	description: "The labelled ad line in the game chat and on the chat page",
	href: "/admin/sponsor-lines",
	icon: BadgeDollarSignIcon,
	minRole: "mod",
	title: "Sponsor lines",
};
