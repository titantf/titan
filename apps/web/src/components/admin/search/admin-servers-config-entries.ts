// The fields of /admin/servers/config, for the console search. The anchors are
// the ids of the inputs (components/servers/admin).
import type { Role } from "@hype/auth/role-rank";
import { type LucideIcon, ServerCogIcon } from "lucide-react";

export interface AdminSetting {
	anchor: string;
	icon: LucideIcon;
	keywords: string;
	minRole: Role;
	page: string;
	sub: string;
	title: string;
}

export const SERVERS_CONFIG_ENTRIES: readonly AdminSetting[] = [
	{
		anchor: "cfg-siteUrl",
		icon: ServerCogIcon,
		keywords: "links address domain",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · used in Discord links",
		title: "Site URL",
	},
	{
		anchor: "cfg-fastDlBaseUrl",
		icon: ServerCogIcon,
		keywords: "map download fast bsp",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · where maps are downloaded from",
		title: "FastDL base URL",
	},
	{
		anchor: "cfg-seedRoleId",
		icon: ServerCogIcon,
		keywords: "discord ping role looking for players",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · Discord role pinged on seed requests",
		title: "Seed role id",
	},
	{
		anchor: "cfg-seedWebhookUrl",
		icon: ServerCogIcon,
		keywords: "discord looking for players",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · Discord channel for seed requests",
		title: "Seed webhook",
	},
	{
		anchor: "cfg-mapRequestWebhookUrl",
		icon: ServerCogIcon,
		keywords: "discord maps",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · Discord channel for map requests",
		title: "Map request webhook",
	},
	{
		anchor: "cfg-autoSeed-enabled",
		icon: ServerCogIcon,
		keywords: "afk seeding move xp boost limit ping moves hour",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · moves AFK players to servers that need players",
		title: "Auto seed",
	},
	{
		anchor: "cfg-playerAlertAbove",
		icon: ServerCogIcon,
		keywords: "discord staff full busy threshold notify",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · tells staff when a server has more players than this",
		title: "Player count alert",
	},
	{
		anchor: "cfg-referralClaimDays",
		icon: ServerCogIcon,
		keywords: "referral invite friend new player days claim",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · how long a new player can say who invited them",
		title: "Time to say who invited you",
	},
	{
		anchor: "cfg-weeklyDrops",
		icon: ServerCogIcon,
		keywords: "item drop allowance guarantee loot timer week",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · item drops a player who plays gets for sure each week",
		title: "Weekly drops",
	},
	{
		anchor: "cfg-welcomeBoost-enabled",
		icon: ServerCogIcon,
		keywords: "xp boost new returning players percent days break credits start",
		minRole: "root",
		page: "/admin/servers/config",
		sub: "Server settings · extra XP and credits for new and returning players",
		title: "Welcome boost",
	},
];
