import { CrownIcon, ScaleIcon, ShieldBanIcon, UsersIcon } from "lucide-react";

import { BAN_APPEALS_NAV_ITEM } from "@/components/admin/ban-appeals/ban-appeals-nav";
import { CHEATER_LISTS_NAV_ITEM } from "@/components/admin/cheater-lists/cheater-lists-nav";
import { TRADE_BANS_NAV_ITEM } from "@/components/admin/trade-bans/trade-bans-nav";
import type { AdminNavGroup } from "@/config/admin-nav-types";

/** Finding a player, and everything that keeps one out: bans and votes. */
export const PLAYERS_NAV: AdminNavGroup = {
	icon: UsersIcon,
	items: [
		{
			description: "Find a player to ban, sign out or change",
			href: "/admin/users",
			icon: UsersIcon,
			minRole: "mod",
			title: "Players",
		},
		BAN_APPEALS_NAV_ITEM,
		{
			description: "Staff vote on long bans, appeals and unbans",
			href: "/admin/ban-reviews",
			icon: ScaleIcon,
			keywords: "ban reviews",
			minRole: "mod",
			queue: "banReviews",
			title: "Ban votes",
		},
		TRADE_BANS_NAV_ITEM,
		{
			description: "Addresses kept off the game servers",
			href: "/admin/ip-bans",
			icon: ShieldBanIcon,
			minRole: "mod",
			title: "IP bans",
		},
		CHEATER_LISTS_NAV_ITEM,
		{
			description: "Who has Titan+, since when and until when",
			href: "/admin/subscribers",
			icon: CrownIcon,
			keywords: "subscribers",
			minRole: "admin",
			title: "Titan+ members",
		},
	],
	tab: true,
	title: "Players",
};
