import { RELEASES_URL } from "@hype/contracts/release-notes";
import {
	BellIcon,
	CalendarCheckIcon,
	CastleIcon,
	CrownIcon,
	FlameIcon,
	Gamepad2Icon,
	GavelIcon,
	GiftIcon,
	HammerIcon,
	HouseIcon,
	ImagesIcon,
	InfoIcon,
	LibraryBigIcon,
	MedalIcon,
	MegaphoneIcon,
	MessageCircleIcon,
	MessageSquareIcon,
	MessagesSquareIcon,
	PackageIcon,
	PackageOpenIcon,
	ScrollIcon,
	SearchIcon,
	ShoppingBagIcon,
	SmileIcon,
	SparklesIcon,
	StoreIcon,
	TrophyIcon,
	UsersIcon,
} from "lucide-react";

import { EXTERNAL_LINKS } from "@/lib/legacy-redirects";

import { LEADERBOARD_CHILDREN } from "./leaderboard-pages";
import { MARKET_CHILDREN } from "./market-pages";
import { eventsNavItem } from "./nav-events";
import { siteNavGroups } from "./nav-groups-site";
import type { NavGroup } from "./nav-types";

/**
 * Sidebar + command palette navigation. Every page route is reachable from
 * here or from an in-page tab/link of the section it belongs to (detail,
 * edit and "new" pages, casino fair/history tabs and settings tabs).
 */
export const navGroups: NavGroup[] = [
	{
		items: [
			{
				// Signed out, `/` is the landing and the feed lives at /activity.
				// Signed in, `/` is the feed and /activity sends you there.
				children: [{ href: "/activity", signedOut: true, title: "Feed" }],
				href: "/",
				icon: HouseIcon,
				keywords: ["activity", "feed", "posts"],
				title: "Home",
			},
			{ href: "/search", icon: SearchIcon, title: "Search" },
			{
				auth: true,
				href: "/notifications",
				icon: BellIcon,
				title: "Notifications",
			},
		],
		title: "Home",
	},
	{
		items: [
			{
				href: "/forum",
				icon: MessagesSquareIcon,
				title: "Forum",
			},
			{
				// The blog and patch notes are the hub filtered to their type
				// (the old /blog and /patches lists redirect there).
				children: [
					{
						href: "/titan-2",
						keywords: ["major update", "titan 2", "update", "launch"],
						title: "TITAN 2.0",
					},
					{
						href: "/updates?type=blog",
						keywords: ["news", "articles"],
						title: "Blog",
					},
					{
						href: "/updates?type=patch",
						keywords: ["patches", "old changelog"],
						title: "Patch notes archive",
					},
					{
						href: "/return-of-the-legends",
						keywords: ["major update", "legends", "update"],
						title: "Return of the Legends",
					},
				],
				href: "/updates",
				icon: MegaphoneIcon,
				keywords: ["news", "blog", "patches", "patch notes"],
				title: "Updates",
			},
			{ href: "/chat", icon: MessageSquareIcon, title: "Chat" },
			{
				href: "/profiles",
				icon: UsersIcon,
				keywords: ["players", "users"],
				title: "Profiles",
			},
			{
				href: "/bans",
				icon: GavelIcon,
				keywords: ["banned", "sourcebans", "cheaters"],
				title: "Ban Board",
			},
			{
				children: [
					// The boards: the same list as the tabs on their pages (#1334).
					...LEADERBOARD_CHILDREN,
					{
						href: "/titles",
						keywords: ["title of the day", "region owners"],
						title: "Titles",
					},
				],
				href: "/leaderboards",
				icon: TrophyIcon,
				title: "Leaderboards",
			},
			eventsNavItem,
			{
				children: [
					{
						href: "/workshop/collections",
						keywords: ["map packs", "sets"],
						title: "Collections",
					},
					{
						href: "/workshop/contracts",
						keywords: ["player contracts", "player jobs", "escrow"],
						title: "Workshop contracts",
					},
					{
						href: "/workshop/designer",
						keywords: ["name tag", "paint", "dye", "sound", "make an item"],
						title: "Item Designer",
					},
					{ href: "/votes", keywords: ["polls"], title: "Votes" },
					{ auth: true, href: "/workshop/favourites", title: "Favourites" },
					{ auth: true, href: "/votes?scope=mine", title: "My votes" },
				],
				href: "/workshop",
				icon: HammerIcon,
				keywords: ["maps", "submissions"],
				title: "Workshop",
			},
			// Guilds wait on an API switch: off, the row is hidden (isNavVisible)
			// and /guilds redirects to /leaderboards; on, it is a rail section
			// (PRIMARY_NAV_HREFS). Factions are guilds now (/factions redirects).
			{
				href: "/guilds",
				icon: CastleIcon,
				keywords: [
					"clans",
					"guild leaderboard",
					"guild",
					"team",
					"hq",
					"factions",
				],
				newBadge: "guilds",
				title: "Guilds",
			},
			{ href: "/emotes", icon: SmileIcon, title: "Emotes" },
			{
				// The two picture walls; each is a tab of the other.
				children: [
					{
						href: "/history",
						keywords: ["old site", "old titan", "archive"],
						title: "Titan history",
					},
				],
				href: "/weare",
				icon: ImagesIcon,
				keywords: ["gallery", "screenshots", "pictures", "weare", "artwork"],
				title: "We are Titan",
			},
			{
				// The landing for signed-in players (titan#452), in More from Titan.
				// Signed out, `/` is the landing, so the row stays out of the menus.
				auth: true,
				href: "/about",
				icon: InfoIcon,
				keywords: ["landing", "welcome", "what is titan", "front page"],
				title: "About Titan",
			},
			{
				// Titan 3's release notes (#1421): the site's own patch notes are
				// an archive, under Updates.
				external: true,
				href: RELEASES_URL,
				icon: SparklesIcon,
				keywords: ["patch notes", "changelog", "releases", "updates", "github"],
				title: "What's new",
			},
			{
				// The community Discord and the Steam group: rows of More from
				// Titan, out of the account menu's foot since #1054.
				external: true,
				href: EXTERNAL_LINKS.discord,
				icon: MessageCircleIcon,
				keywords: ["discord", "chat", "community", "voice"],
				title: "Discord",
			},
			{
				external: true,
				href: EXTERNAL_LINKS.steamGroup,
				icon: UsersIcon,
				keywords: ["steam", "group", "announcements", "community"],
				title: "Steam group",
			},
		],
		title: "Community",
	},
	{
		items: [
			{
				children: [
					// The Shop's cart button opens it; out of the rail (#1334).
					{ auth: true, href: "/cart", paletteOnly: true, title: "Cart" },
					{
						href: "/supply",
						keywords: ["limited", "crates", "delivery"],
						title: "Supply Store",
					},
					{ href: "/gifts", keywords: ["gift cards"], title: "Gifts" },
					{
						auth: true,
						href: "/bank",
						keywords: ["gems", "exchange", "wallet", "cheat codes"],
						title: "Bank",
					},
					{ auth: true, href: "/promotions", title: "Promotions" },
					{ auth: true, href: "/orders", title: "Orders" },
					{
						auth: true,
						href: "/bank/history",
						keywords: ["history", "transactions", "xp", "credits", "coins"],
						title: "Ledger",
					},
					{
						auth: true,
						href: "/bank/tickets",
						keywords: ["rewards", "reward tickets", "titan+", "plus"],
						title: "Reward tickets",
					},
				],
				href: "/shop",
				icon: ShoppingBagIcon,
				keywords: ["store", "buy"],
				title: "Shop",
			},
			{
				children: [
					...MARKET_CHILDREN,
					// Trades between players sit with the Market (#1335), but are not
					// one of its tabs (#1334): Your orders links to them.
					{
						auth: true,
						href: "/trading",
						keywords: ["trading", "offers"],
						// A new offer starts from a profile or an item; the empty
						// offer page is out of the rail (#1334).
						pages: [
							{
								auth: true,
								href: "/trading/new",
								paletteOnly: true,
								title: "New trade",
							},
						],
						paletteOnly: true,
						title: "Trade",
					},
				],
				href: "/market",
				icon: StoreIcon,
				keywords: ["black market", "mystery boxes"],
				title: "Market",
			},
			{
				href: "/items",
				icon: LibraryBigIcon,
				keywords: ["item catalog", "item database", "all items", "wiki"],
				title: "Item Catalog",
			},
			{
				href: "/drops",
				icon: PackageOpenIcon,
				keywords: [
					"recent drops",
					"unboxes",
					"loot",
					"item history",
					"ownership",
					"serial",
				],
				title: "Drops",
			},
			{
				auth: true,
				children: [
					{
						auth: true,
						href: "/loadout",
						keywords: [
							"wardrobe",
							"cosmetics",
							"flair",
							"stances",
							"taunts",
							"unusual",
							"avatar",
							"site look",
							"wallet leather",
							"page background",
						],
						title: "Loadout",
					},
					{ auth: true, href: "/collection", title: "Collection" },
					{
						auth: true,
						href: "/inventory/medals",
						keywords: ["badges", "3d badges", "achievements"],
						title: "Medals",
					},
					{ auth: true, href: "/inventory/cards", title: "Cards" },
					{ auth: true, href: "/chemistry", title: "Chemistry" },
					{ auth: true, href: "/inventory/search", title: "Find items" },
				],
				href: "/inventory",
				icon: PackageIcon,
				keywords: ["chests", "unbox", "mystery boxes"],
				title: "Inventory",
			},
			{
				// The casino, crates and arcade are 18+: hidden for under-18 players.
				adultOnly: true,
				// Giveaways is a row of its own, right under this one (#1523).
				apart: ["/arcade/giveaways"],
				children: [
					{
						href: "/arcade/farm",
						keywords: ["farm", "crops", "seeds", "drips", "arcade"],
						title: "Titan Farm",
					},
					{
						href: "/arcade/climb",
						keywords: ["tower", "daily game"],
						title: "The Climb",
					},
					{ href: "/arcade/fortune", title: "Fort Fortune" },
					{ href: "/arcade/coinflips", title: "Coinflips" },
					{ href: "/arcade/jackpot", title: "Jackpot" },
					{ href: "/arcade/lottery", title: "Lottery" },
					{ href: "/arcade/breakthesafe", title: "Break the Safe" },
				],
				href: "/arcade",
				icon: Gamepad2Icon,
				keywords: ["casino", "games", "minigame", "climb", "daily game"],
				newBadge: "arcade",
				title: "Arcade",
			},
			{
				// Under /arcade, so it is 18+ like every page there.
				adultOnly: true,
				href: "/arcade/giveaways",
				icon: GiftIcon,
				keywords: ["giveaway", "free items", "raffle", "arcade"],
				title: "Giveaways",
			},
			{
				href: "/battlepass",
				icon: MedalIcon,
				keywords: ["battle pass", "tiers", "rewards"],
				title: "Battle Passes",
			},
			{
				children: [
					{
						href: "/contracts/daily",
						keywords: ["daily contracts", "quests", "dailies", "drops"],
						title: "Daily",
					},
					{
						href: "/contracts/campaign",
						keywords: ["campaign contracts", "challenges", "campaigns"],
						title: "Campaign",
					},
					{
						href: "/contracts/community",
						keywords: [
							"community contract",
							"community goal",
							"community challenge",
							"weekly goal",
						],
						title: "Community",
					},
					{
						href: "/contracts/team",
						keywords: ["team contracts", "red vs blu", "running now"],
						title: "Team",
					},
					{
						href: "/contracts/bounties",
						keywords: [
							"contract market",
							"jobs",
							"job market",
							"bounties",
							"side contracts",
						],
						title: "Market",
					},
				],
				href: "/contracts",
				icon: ScrollIcon,
				keywords: ["quests", "jobs", "challenges", "bounties", "market"],
				title: "Contracts",
			},
			{
				auth: true,
				href: "/dailies",
				icon: CalendarCheckIcon,
				keywords: ["daily", "rewards"],
				title: "Dailies",
			},
			{
				href: "/rebirth",
				icon: FlameIcon,
				keywords: ["prestige", "level", "xp boost", "reset"],
				title: "Rebirth",
			},
			{
				children: [
					{
						auth: true,
						href: "/loadout?tab=site",
						keywords: [
							"titan+ settings",
							"custom title",
							"name colour",
							"trail",
						],
						title: "Personalize",
					},
				],
				href: "/plus",
				icon: CrownIcon,
				keywords: ["plus", "premium"],
				title: "Titan+",
			},
		],
		title: "Economy",
	},
	...siteNavGroups,
];
