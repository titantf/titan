import {
	BookOpenIcon,
	ChartColumnIcon,
	CircleHelpIcon,
	ClapperboardIcon,
	CreditCardIcon,
	DownloadIcon,
	GiftIcon,
	GlobeIcon,
	HandshakeIcon,
	LifeBuoyIcon,
	MapIcon,
	PaletteIcon,
	ScrollTextIcon,
	ServerIcon,
	SettingsIcon,
	ShieldIcon,
	TerminalIcon,
	TicketIcon,
} from "lucide-react";

import { DOCS_URL } from "@/components/core/docs-link";

import type { NavGroup } from "./nav-types";

/** The tools, servers, support and account groups of `navGroups` (nav-groups.ts). */
export const siteNavGroups: NavGroup[] = [
	{
		items: [
			{
				// The HUD builder is a tab of Studio (#742), no row of its own.
				// Hidden while the `hud` switch is off (the server has no copy
				// of TF2's HUD files); /studio/hud then redirects to /downloads.
				children: [
					{
						href: "/studio/hud",
						keywords: ["hud", "hud builder", "hud editor", "tf2 hud"],
						title: "HUD builder",
					},
					{
						// The MvM Mission Maker is a tab of Studio too (#919).
						href: "/studio/missions",
						keywords: [
							"mvm",
							"mann vs machine",
							"mission maker",
							"popfile",
							"pop file",
							"rafmod",
							"wave",
						],
						title: "Mission Maker",
					},
				],
				href: "/studio/film",
				icon: ClapperboardIcon,
				keywords: [
					"easy sfm",
					"sfm",
					"source filmmaker",
					"studio",
					"film",
					"poster",
					"gif",
					"taunt",
					"tf2",
				],
				newBadge: "studio",
				title: "Studio",
			},
		],
		title: "TF2 tools",
	},
	{
		items: [
			{
				children: [
					{
						href: "/servers/parties",
						keywords: ["lfg", "looking for group", "party", "group"],
						title: "Parties",
					},
				],
				href: "/servers",
				icon: ServerIcon,
				keywords: ["servers", "random server", "join", "quick join"],
				title: "Play",
			},
			{ href: "/commands", icon: TerminalIcon, title: "Commands" },
			{ href: "/maps", icon: MapIcon, title: "Maps" },
			{
				href: "/stats",
				icon: ChartColumnIcon,
				keywords: ["statistics"],
				title: "Stats",
			},
			{ href: "/worldmap", icon: GlobeIcon, title: "World Map" },
			{ href: "/downloads", icon: DownloadIcon, title: "Downloads" },
			{
				href: "/brand",
				icon: PaletteIcon,
				keywords: ["press", "logo", "media kit"],
				title: "Brand kit",
			},
		],
		title: "Servers",
	},
	{
		items: [
			{
				children: [
					{ href: "/support/report", keywords: ["abuse"], title: "Report" },
					{ href: "/apply", keywords: ["staff"], title: "Apply" },
					{
						href: "/sponsorship",
						keywords: ["youtube", "creator", "sponsorship"],
						title: "Creator sponsorship",
					},
				],
				href: "/support",
				icon: LifeBuoyIcon,
				title: "Support",
			},
			{
				href: "/help",
				icon: CircleHelpIcon,
				keywords: ["faq"],
				title: "Help",
			},
			{ auth: true, href: "/tickets", icon: TicketIcon, title: "Tickets" },
			{
				children: [
					{
						auth: true,
						href: "/servers/sponsored/order",
						title: "Order a server",
					},
					{
						auth: true,
						href: "/servers/sponsored/servers",
						title: "My servers",
					},
					{
						auth: true,
						href: "/servers/sponsored/billing",
						keywords: ["billing"],
						title: "Server invoices",
					},
				],
				href: "/servers/sponsored",
				icon: HandshakeIcon,
				keywords: ["hosting", "startups", "sponsor", "server hosting"],
				title: "Sponsored servers",
			},
			{
				children: [
					{ href: "/terms", title: "Terms" },
					{ href: "/privacy", title: "Privacy" },
					{ href: "/formatting", title: "Formatting" },
				],
				href: "/rules",
				icon: ScrollTextIcon,
				title: "Rules",
			},
			{
				href: DOCS_URL,
				icon: BookOpenIcon,
				keywords: ["documentation", "guides", "wiki", "game modes", "api"],
				title: "Docs",
			},
		],
		title: "Support",
	},
	{
		items: [
			{
				auth: true,
				children: [
					{ auth: true, href: "/settings/general", title: "General" },
					{
						auth: true,
						href: "/settings/customization",
						title: "Customization",
					},
					{ auth: true, href: "/settings/game", title: "Game" },
					{ auth: true, href: "/settings/privacy", title: "Privacy" },
					{ auth: true, href: "/settings/connections", title: "Connections" },
					{ auth: true, href: "/settings/sessions", title: "Sessions" },
					{ auth: true, href: "/settings/data", title: "Your data" },
				],
				href: "/settings",
				icon: SettingsIcon,
				title: "Settings",
			},
			{
				auth: true,
				href: "/referrals",
				icon: GiftIcon,
				keywords: ["invite"],
				title: "Referrals",
			},
			{ auth: true, href: "/billing", icon: CreditCardIcon, title: "Billing" },
			{
				href: "/admin",
				icon: ShieldIcon,
				keywords: ["staff", "moderation"],
				minRole: "mod",
				title: "Admin",
			},
		],
		title: "Account",
	},
];
