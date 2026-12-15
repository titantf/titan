import { hasRole, type Role } from "@hype/auth/role-rank";
import {
	defaultFeatureFlags,
	type FeatureFlagKey,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";
import type { StaffQueueKey } from "@hype/contracts/staff-queues";
import {
	ActivityIcon,
	BellRingIcon,
	BookOpenIcon,
	BriefcaseIcon,
	CalendarIcon,
	CoinsIcon,
	CrownIcon,
	FileTextIcon,
	FlaskConicalIcon,
	GaugeIcon,
	GemIcon,
	GlobeIcon,
	KeyRoundIcon,
	type LucideIcon,
	MailIcon,
	MapIcon,
	MegaphoneIcon,
	MessagesSquareIcon,
	NewspaperIcon,
	PackageIcon,
	ReceiptIcon,
	RssIcon,
	ScaleIcon,
	ScrollTextIcon,
	ServerIcon,
	SettingsIcon,
	ShieldIcon,
	ShoppingCartIcon,
	SparklesIcon,
	SquarePenIcon,
	SwordsIcon,
	TagIcon,
	TagsIcon,
	TerminalIcon,
	TicketIcon,
	ToggleRightIcon,
	TruckIcon,
	UsersIcon,
} from "lucide-react";
import type { Route } from "next";

/** Work waiting for staff, counted by GET /api/admin/queues. */
export type AdminQueueKey = StaffQueueKey;

export interface AdminNavItem {
	description?: string;
	/** Hidden while this feature flag is off (`GET /api/core/flags`). */
	flag?: FeatureFlagKey;
	href: Route;
	icon: LucideIcon;
	/** Lowest role that sees the entry (the API enforces the same rule). */
	minRole: Role;
	/** Shows the number of waiting items beside the entry. */
	queue?: AdminQueueKey;
	title: string;
}

export interface AdminNavGroup {
	/** The section in the phone bar and its More sheet (admin-nav-bar.ts). */
	icon: LucideIcon;
	items: AdminNavItem[];
	/** Has its own slot in the phone bar; the other sections sit behind More. */
	tab?: true;
	title: string;
}

/**
 * Staff console navigation (owned by the admin package). Grouped by what
 * staff look after: players, what players write, what Titan announces, the
 * game servers, money, support. Other packages may append their own pages.
 */
export const adminNavGroups: AdminNavGroup[] = [
	{
		icon: GaugeIcon,
		items: [
			{
				description: "What needs you now, and what staff did",
				href: "/admin",
				icon: GaugeIcon,
				minRole: "mod",
				title: "Activity",
			},
			{
				description: "Switch site features on and off",
				href: "/admin/flags",
				icon: ToggleRightIcon,
				// Mirrors the admin guard of /api/admin/flags.
				minRole: "admin",
				title: "Feature flags",
			},
		],
		tab: true,
		title: "Overview",
	},
	{
		icon: UsersIcon,
		items: [
			{
				description: "Search players, bans, balances",
				href: "/admin/users",
				icon: UsersIcon,
				minRole: "mod",
				title: "Players",
			},
			{
				description: "Staff votes on long bans, appeals and unbans",
				href: "/admin/ban-reviews",
				icon: ScaleIcon,
				minRole: "mod",
				queue: "banReviews",
				title: "Ban reviews",
			},
			{
				description: "Who has Titan+ now, since when and until when",
				href: "/admin/subscribers",
				icon: CrownIcon,
				minRole: "admin",
				title: "Subscribers",
			},
			{
				description: "Staff members, their roles and when they end",
				href: "/admin/staff",
				icon: ShieldIcon,
				minRole: "root",
				title: "Team",
			},
			{
				description: "Your @titan.tf address, forwarded to your own inbox",
				href: "/admin/email",
				icon: MailIcon,
				minRole: "admin",
				title: "Staff email",
			},
			{
				description: "Audit log of staff actions",
				href: "/admin/logs",
				icon: ScrollTextIcon,
				minRole: "admin",
				title: "Staff audit log",
			},
			{
				description: "Grant Titanium item variants",
				href: "/admin/titanium",
				icon: GemIcon,
				minRole: "admin",
				title: "Titanium",
			},
			{
				description: "Chemistry Set runs and grants",
				href: "/admin/chemistry",
				icon: FlaskConicalIcon,
				minRole: "admin",
				title: "Chemistry Sets",
			},
		],
		tab: true,
		title: "People",
	},
	{
		icon: MessagesSquareIcon,
		items: [
			{
				description: "Activity posts and comments: find, remove, restore",
				href: "/admin/posts",
				icon: SquarePenIcon,
				minRole: "mod",
				title: "Posts",
			},
			{
				description: "Threads, replies and categories",
				href: "/admin/forum",
				icon: MessagesSquareIcon,
				minRole: "mod",
				title: "Forum",
			},
			{
				description: "Forum tags: names, colours and order",
				href: "/forum/tags",
				icon: TagsIcon,
				// Same role as the page and the tag endpoints.
				minRole: "admin",
				title: "Forum tags",
			},
			{
				description: "Review and manage community events",
				href: "/admin/events",
				icon: CalendarIcon,
				minRole: "mod",
				queue: "events",
				title: "Events",
			},
			{
				description: "Challenge factory: packs, challenges, rewards",
				flag: "challenges",
				href: "/admin/challenges",
				icon: SwordsIcon,
				minRole: "mod",
				title: "Challenges",
			},
		],
		tab: true,
		title: "Community",
	},
	{
		icon: MegaphoneIcon,
		items: [
			{
				description: "In-game news, blog posts and patch notes",
				href: "/admin/news",
				icon: NewspaperIcon,
				minRole: "mod",
				title: "News",
			},
			{
				description: "Global and home page banners",
				href: "/admin/alerts",
				icon: BellRingIcon,
				minRole: "admin",
				title: "Alerts",
			},
			{
				description: "Post an embed to a Discord channel",
				href: "/admin/discord",
				icon: MegaphoneIcon,
				minRole: "mod",
				title: "Discord",
			},
			{
				description: "RSS feeds that news bots post to the Activity feed",
				href: "/admin/feeds",
				icon: RssIcon,
				minRole: "admin",
				title: "News feeds",
			},
		],
		title: "Announcements",
	},
	{
		icon: ServerIcon,
		items: [
			{
				description: "Registry, plugin tokens and RCON",
				href: "/admin/servers",
				icon: ServerIcon,
				minRole: "admin",
				title: "Game servers",
			},
			{
				description: "Map library and map requests from players",
				href: "/admin/servers/maps",
				icon: MapIcon,
				minRole: "mod",
				queue: "mapRequests",
				title: "Maps",
			},
			{
				description: "Chat commands shown on /commands",
				href: "/admin/servers/commands",
				icon: TerminalIcon,
				minRole: "mod",
				title: "Commands",
			},
			{
				description: "Seed requests and recent player connects",
				href: "/admin/servers/logs",
				icon: FileTextIcon,
				minRole: "mod",
				title: "Server logs",
			},
			{
				description: "The Titan build each game server reports",
				href: "/admin/servers/builds",
				icon: PackageIcon,
				minRole: "mod",
				title: "Builds",
			},
			{
				description: "Game API sync, trust tiers, suspensions, event audit",
				href: "/admin/servers/game-api",
				icon: ActivityIcon,
				minRole: "admin",
				title: "Game API",
			},
			{
				description: "Run RCON commands on game servers",
				href: "/admin/servers/rcon",
				icon: TerminalIcon,
				minRole: "admin",
				title: "RCON",
			},
			{
				description: "Plugin configuration and game version",
				href: "/admin/servers/config",
				icon: SettingsIcon,
				minRole: "root",
				title: "Config",
			},
			{
				description: "Required game patch version",
				href: "/admin/servers/version",
				icon: TagIcon,
				minRole: "root",
				title: "Version",
			},
		],
		title: "Servers",
	},
	{
		icon: CoinsIcon,
		items: [
			{
				description: "Coupons, grants and exchange stock",
				href: "/admin/commerce",
				icon: CoinsIcon,
				minRole: "admin",
				title: "Commerce",
			},
			{
				description: "Store items: edit, create, retire, put on sale",
				href: "/admin/items",
				icon: PackageIcon,
				// Same role as GET and PATCH /api/inventory/admin/items* and the
				// page (ITEM_PAGE_ROLES in components/admin/items/item-pages.ts).
				minRole: "admin",
				title: "Items",
			},
			{
				description: "Orders and donations by player",
				href: "/admin/commerce/orders",
				icon: ShoppingCartIcon,
				minRole: "admin",
				title: "Orders",
			},
			{
				description: "Any player's XP, credits, gems and coins, with CSV",
				href: "/admin/commerce/ledger",
				icon: ScrollTextIcon,
				// Same role as GET /api/admin/ledger/:id.
				minRole: "admin",
				title: "Ledger",
			},
			{
				description: "What all players hold and spend, by country",
				href: "/admin/commerce/economy",
				icon: GlobeIcon,
				// Same role as GET /api/admin/economy.
				minRole: "admin",
				title: "Whole economy",
			},
			{
				description: "Titan+ paid in TF2 keys through the trade bot",
				href: "/admin/commerce/key-payments",
				icon: KeyRoundIcon,
				minRole: "admin",
				title: "Key payments",
			},
			{
				description: "Reward tickets: earn rates and the Titan+ price",
				href: "/admin/commerce/tickets",
				icon: TicketIcon,
				minRole: "admin",
				title: "Reward tickets",
			},
			{
				description: "Supply Store goods, stock and deliveries",
				href: "/admin/supply",
				icon: TruckIcon,
				minRole: "admin",
				title: "Supply Store",
			},
			{
				description: "Quests, battle passes and contracts",
				href: "/admin/progression",
				icon: SparklesIcon,
				minRole: "admin",
				title: "Progression",
			},
			{
				description: "Review paid jobs players designed",
				href: "/admin/progression/player-contracts",
				icon: BriefcaseIcon,
				minRole: "mod",
				title: "Player jobs",
			},
		],
		title: "Economy",
	},
	{
		icon: TicketIcon,
		items: [
			{
				description: "All support tickets",
				href: "/admin/support/tickets",
				icon: TicketIcon,
				minRole: "mod",
				queue: "tickets",
				title: "Tickets",
			},
			{
				description: "Review player help articles and topics",
				href: "/admin/support/help",
				icon: BookOpenIcon,
				minRole: "mod",
				queue: "helpArticles",
				title: "Help articles",
			},
			{
				description: "Sponsored server orders",
				href: "/admin/support/servers",
				icon: ServerIcon,
				minRole: "root",
				title: "Sponsored servers",
			},
			{
				description: "Sponsored server invoices",
				href: "/admin/support/invoices",
				icon: ReceiptIcon,
				minRole: "root",
				title: "Invoices",
			},
		],
		tab: true,
		title: "Support",
	},
];

/**
 * Groups and items the role may open with these feature flags (registry
 * defaults until they have loaded; empty groups dropped).
 */
export function visibleAdminNavGroups(
	role: string | null | undefined,
	flags: FeatureFlags = defaultFeatureFlags()
): AdminNavGroup[] {
	return adminNavGroups
		.map((g) => ({
			...g,
			items: g.items.filter(
				(i) => hasRole(role, i.minRole) && !(i.flag && !flags[i.flag])
			),
		}))
		.filter((g) => g.items.length > 0);
}

const ALL_ADMIN_HREFS: string[] = adminNavGroups.flatMap((g) =>
	g.items.map((i) => i.href as string)
);

const matches = (pathname: string, href: string) =>
	href === "/admin"
		? pathname === "/admin"
		: pathname === href || pathname.startsWith(`${href}/`);

/**
 * The nav entry for `pathname`: the longest matching href, so
 * /admin/servers/logs highlights "Server logs" only, not "Game servers".
 * (/admin/servers/news is an old address that redirects to News.)
 */
export function activeAdminHref(pathname: string): string | null {
	let best: string | null = null;
	for (const href of ALL_ADMIN_HREFS) {
		if (matches(pathname, href) && (!best || href.length > best.length)) {
			best = href;
		}
	}
	return best;
}

export const isActiveAdminPath = (pathname: string, href: string): boolean =>
	activeAdminHref(pathname) === href;
