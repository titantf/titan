import { SwordsIcon } from "lucide-react";

import type { AdminNavItem } from "@/config/admin-nav";

/**
 * The staff nav entry of mission pools (titantf/titan#1488), listed under
 * Servers right below Map pools. Plain data with no client code, so server
 * components can read the nav too.
 */
export const MISSION_POOLS_NAV_ITEM: AdminNavItem = {
	description:
		"Mann vs. Machine missions the servers play, and how often each comes up",
	href: "/admin/servers/mission-pools",
	icon: SwordsIcon,
	minRole: "mod",
	title: "Mission pools",
};
