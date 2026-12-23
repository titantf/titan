import { SwordsIcon } from "lucide-react";

import type { AdminNavItem } from "@/config/admin-nav";

/**
 * The staff nav entry of Mission Maker missions sent in for the game servers
 * (titantf/titan#1490), under Servers right below Map pools. Plain data with
 * no client code, so server components can read the nav too.
 */
export const MISSION_SUBMISSIONS_NAV_ITEM: AdminNavItem = {
	description: "Missions players made and sent in for the game servers",
	href: "/admin/mission-submissions",
	icon: SwordsIcon,
	minRole: "mod",
	queue: "missionSubmissions",
	title: "Mission reviews",
};
