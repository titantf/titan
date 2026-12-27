import { ScanEyeIcon } from "lucide-react";

import type { AdminNavItem } from "@/config/admin-nav";

/**
 * The staff nav entry of the public cheater lists (#2907). Plain data with no
 * client code, so server components can read the nav too.
 */
export const CHEATER_LISTS_NAV_ITEM: AdminNavItem = {
	description: "Players on a public list of TF2 cheaters",
	href: "/admin/cheater-lists",
	icon: ScanEyeIcon,
	keywords: "cheater lists ban history",
	// Same role as GET /api/admin/cheater-lists.
	minRole: "mod",
	title: "Known cheaters",
};
