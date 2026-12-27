import {
	BookOpenIcon,
	BotIcon,
	ChartColumnIcon,
	ChevronsUpIcon,
	CircleHelpIcon,
	ClapperboardIcon,
	CreditCardIcon,
	DatabaseIcon,
	DownloadIcon,
	FileTextIcon,
	FlagIcon,
	Gamepad2Icon,
	GiftIcon,
	GlobeIcon,
	HandHeartIcon,
	HandshakeIcon,
	LayoutDashboardIcon,
	LifeBuoyIcon,
	LinkIcon,
	LockIcon,
	MapIcon,
	MessagesSquareIcon,
	MonitorSmartphoneIcon,
	PaletteIcon,
	ReceiptTextIcon,
	ScrollTextIcon,
	ServerIcon,
	SettingsIcon,
	ShieldCheckIcon,
	ShieldIcon,
	ShoppingCartIcon,
	SlidersHorizontalIcon,
	TerminalIcon,
	TicketIcon,
	TypeIcon,
	UserPlusIcon,
	VideoIcon,
} from "lucide-react";
import type { Route } from "next";

import { DOCS_URL, HELP_URL } from "@/components/core/docs-link";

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
						icon: LayoutDashboardIcon,
						keywords: ["hud", "hud builder", "hud editor", "tf2 hud"],
						title: "HUD builder",
					},
					{
						// The MvM Mission Maker is a tab of Studio too (#919).
						href: "/studio/missions",
						icon: BotIcon,
						keywords: [
							"mvm",
							"mann vs machine",
							"mission maker",
							"missions",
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
						href: "/servers/boosts",
						icon: ChevronsUpIcon,
						keywords: ["server boost", "xp boost", "titan+"],
						title: "Boosts",
					},
				],
				href: "/servers",
				icon: ServerIcon,
				keywords: [
					"servers",
					"server list",
					"random server",
					"join",
					"quick join",
					"lfg",
					"looking for group",
					"party",
					"parties",
					"group",
				],
				title: "Play",
			},
			{ href: "/commands", icon: TerminalIcon, title: "Commands" },
			{
				href: "/maps",
				icon: MapIcon,
				keywords: ["map list"],
				title: "Maps",
			},
			{
				href: "/stats",
				icon: ChartColumnIcon,
				keywords: ["statistics"],
				title: "Stats",
			},
			{ href: "/worldmap", icon: GlobeIcon, title: "World Map" },
			{
				href: "/downloads",
				icon: DownloadIcon,
				keywords: ["launcher", "app", "desktop app"],
				title: "Downloads",
			},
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
					{
						href: "/support/report",
						icon: FlagIcon,
						keywords: ["abuse", "report a player", "hacker", "cheater"],
						title: "Report",
					},
					{
						href: "/support/topics",
						icon: MessagesSquareIcon,
						keywords: ["public tickets", "questions", "answers"],
						title: "Public topics",
					},
					{
						href: "/apply",
						icon: UserPlusIcon,
						keywords: [
							"staff",
							"apply for staff",
							"become staff",
							"become a moderator",
							"become moderator",
						],
						title: "Apply",
					},
					{
						href: "/sponsorship",
						icon: VideoIcon,
						keywords: ["youtube", "creator", "sponsorship"],
						title: "Creator sponsorship",
					},
				],
				href: "/support",
				icon: LifeBuoyIcon,
				keywords: [
					"appeal",
					"ban appeal",
					"unban",
					"contact",
					"refund",
					"lost item",
					"bug",
					"report a bug",
				],
				title: "Support",
			},
			{
				// The docs' help pages (#841). Saved menus know the row as "help".
				href: HELP_URL as Route,
				icon: CircleHelpIcon,
				id: "help",
				keywords: ["faq", "help center"],
				title: "Help",
			},
			{
				auth: true,
				href: "/tickets",
				icon: TicketIcon,
				keywords: ["tickets", "support tickets", "reports", "appeals"],
				title: "My requests",
			},
			{
				children: [
					{
						auth: true,
						href: "/servers/sponsored/order",
						icon: ShoppingCartIcon,
						title: "Order a server",
					},
					{
						auth: true,
						href: "/servers/sponsored/servers",
						icon: ServerIcon,
						title: "My servers",
					},
					{
						auth: true,
						href: "/servers/sponsored/billing",
						icon: ReceiptTextIcon,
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
					{ href: "/terms", icon: FileTextIcon, title: "Terms" },
					{ href: "/privacy", icon: ShieldCheckIcon, title: "Privacy" },
					{ href: "/formatting", icon: TypeIcon, title: "Formatting" },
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
					{
						auth: true,
						href: "/settings/general",
						icon: SlidersHorizontalIcon,
						title: "General",
					},
					{
						auth: true,
						href: "/settings/customization",
						icon: PaletteIcon,
						title: "Customization",
					},
					{
						auth: true,
						href: "/settings/game",
						icon: Gamepad2Icon,
						title: "Game",
					},
					{
						auth: true,
						href: "/settings/privacy",
						icon: LockIcon,
						title: "Privacy",
					},
					{
						auth: true,
						href: "/settings/connections",
						icon: LinkIcon,
						keywords: ["link discord", "connect discord", "link steam"],
						title: "Connections",
					},
					{
						auth: true,
						href: "/settings/sessions",
						icon: MonitorSmartphoneIcon,
						title: "Sessions",
					},
					{
						auth: true,
						href: "/settings/data",
						icon: DatabaseIcon,
						title: "Your data",
					},
				],
				href: "/settings",
				icon: SettingsIcon,
				keywords: ["preferences", "account", "options"],
				title: "Settings",
			},
			{
				href: "/referrals",
				icon: GiftIcon,
				keywords: ["invite", "friend"],
				title: "Referrals",
			},
			{
				auth: true,
				href: "/helpers",
				icon: HandHeartIcon,
				keywords: ["newcomer", "thank", "help"],
				title: "Helpers",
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
