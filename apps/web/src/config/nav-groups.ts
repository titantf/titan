import {
	BellIcon,
	CalendarCheckIcon,
	CalendarIcon,
	CastleIcon,
	CrownIcon,
	Gamepad2Icon,
	HammerIcon,
	HouseIcon,
	MedalIcon,
	MegaphoneIcon,
	MessageSquareIcon,
	MessagesSquareIcon,
	PackageIcon,
	PackageOpenIcon,
	RepeatIcon,
	ScrollIcon,
	SearchIcon,
	ShoppingBagIcon,
	SmileIcon,
	StoreIcon,
	SwordsIcon,
	TrophyIcon,
	UsersIcon,
} from "lucide-react";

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
				children: [
					{ href: "/activity", signedOut: true, title: "Activity feed" },
				],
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
				children: [
					{
						href: "/forum/tags",
						keywords: ["categories"],
						minRole: "admin",
						title: "Manage tags",
					},
				],
				href: "/forum",
				icon: MessagesSquareIcon,
				title: "Forum",
			},
			{
				// TITAN 2.0 (/titan-2) joins here on launch day: it 404s in
				// production until its gate in app/(update)/titan-2 goes. The
				// blog and patch notes are the hub filtered to their type (the
				// old /blog and /patches lists redirect there).
				children: [
					{
						href: "/updates?type=blog",
						keywords: ["news", "articles"],
						title: "Blog",
					},
					{
						href: "/updates?type=patch",
						keywords: ["patches", "changelog"],
						title: "Patch notes",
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
				children: [
					{
						href: "/leaderboards/seasons",
						keywords: ["season", "season xp", "season level"],
						title: "Seasons",
					},
					{ href: "/leaderboards/activity", title: "Activity" },
					{ href: "/leaderboards/arcade", title: "Arcade" },
					{ href: "/leaderboards/countries", title: "Countries" },
					{ href: "/leaderboards/dodgeball", title: "Dodgeball" },
					{
						href: "/titles",
						keywords: ["title of the day", "region owners"],
						title: "Titles",
					},
					// A tab of the Overall board (was the /couples page); the
					// command palette lists it, the menus do not.
					{
						href: "/leaderboards?tab=couples",
						keywords: ["couples", "weddings", "marriage"],
						title: "Couples",
					},
				],
				href: "/leaderboards",
				icon: TrophyIcon,
				title: "Leaderboards",
			},
			{
				children: [
					{ href: "/calendar", title: "Calendar" },
					{ href: "/raids", title: "Raids" },
					{
						href: "/advent",
						keywords: ["christmas", "december", "doors"],
						title: "Advent calendar",
					},
					{
						href: "/secret-santa",
						keywords: ["christmas", "gift exchange"],
						title: "Secret Santa",
					},
					{ auth: true, href: "/events/my", title: "My events" },
					{
						auth: true,
						href: "/events/participated",
						title: "Participated",
					},
					{ auth: true, href: "/events/new", title: "New event" },
				],
				href: "/events",
				icon: CalendarIcon,
				title: "Events",
			},
			{
				children: [
					{
						href: "/workshop/collections",
						keywords: ["map packs", "sets"],
						title: "Collections",
					},
					{
						href: "/workshop/contracts",
						keywords: ["player contracts", "jobs", "escrow"],
						title: "Player jobs",
					},
					{
						href: "/workshop/designer",
						keywords: ["name tag", "dye", "sound", "make an item"],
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
			{
				children: [{ href: "/challenges/law-modules", title: "Law modules" }],
				// Hidden while the `challenges` flag is off (/challenges then
				// redirects to /contracts).
				flag: "challenges",
				href: "/challenges",
				icon: SwordsIcon,
				title: "Challenges",
			},
			// Guilds wait on an API switch: while it is off the row is hidden
			// (isNavVisible) and /guilds redirects to /leaderboards. Guilds is a rail
			// section (PRIMARY_NAV_HREFS) while it is on. Factions are guilds
			// now (/factions redirects here).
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
		],
		title: "Community",
	},
	{
		items: [
			{
				children: [
					{ auth: true, href: "/cart", title: "Cart" },
					{
						href: "/supply",
						keywords: ["limited", "crates", "delivery"],
						title: "Supply Store",
					},
					{ href: "/gifts", keywords: ["gift cards"], title: "Gifts" },
					{
						auth: true,
						href: "/gems",
						keywords: ["exchange", "cheat codes"],
						title: "Gems",
					},
					{ auth: true, href: "/promotions", title: "Promotions" },
					{ auth: true, href: "/orders", title: "Orders" },
					{
						auth: true,
						href: "/gems/history",
						keywords: ["history", "transactions", "xp", "credits", "coins"],
						title: "Ledger",
					},
					{
						auth: true,
						href: "/gems/tickets",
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
					{
						href: "/market/posts",
						keywords: ["trade posts", "wanted", "have"],
						title: "Trade posts",
					},
					{
						auth: true,
						href: "/market/orders",
						keywords: ["buy orders", "sales"],
						title: "Your orders",
					},
				],
				href: "/market",
				icon: StoreIcon,
				keywords: ["black market", "mystery boxes"],
				title: "Market",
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
				children: [{ auth: true, href: "/trading/new", title: "New trade" }],
				href: "/trading",
				icon: RepeatIcon,
				keywords: ["trading", "offers"],
				title: "Trade",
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
						],
						title: "Loadout",
					},
					{ auth: true, href: "/collection", title: "Collection" },
					{ auth: true, href: "/inventory/cards", title: "Cards" },
					{ auth: true, href: "/chemistry", title: "Chemistry" },
					{ auth: true, href: "/inventory/search", title: "Find items" },
				],
				href: "/inventory",
				icon: PackageIcon,
				title: "Inventory",
			},
			{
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
					{
						flag: "fortune",
						href: "/arcade/fortune",
						title: "Fort Fortune",
					},
					{ href: "/arcade/coinflips", title: "Coinflips" },
					{ href: "/arcade/jackpot", title: "Jackpot" },
					{ href: "/arcade/lottery", title: "Lottery" },
					{ href: "/arcade/breakthesafe", title: "Break the Safe" },
					{ href: "/arcade/giveaways", title: "Giveaways" },
					{
						href: "/arcade/chests",
						keywords: ["mystery boxes"],
						title: "Chests",
					},
				],
				// The casino, crates and arcade kill switch (off for under-18 players).
				flag: "arcade",
				href: "/arcade",
				icon: Gamepad2Icon,
				keywords: ["casino", "games", "minigame", "climb", "daily game"],
				newBadge: "arcade",
				title: "Arcade",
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
						href: "/contracts?view=pool",
						keywords: ["quests", "reported quests"],
						title: "Quest pool",
					},
				],
				href: "/contracts",
				icon: ScrollIcon,
				keywords: ["quests", "jobs", "side contracts", "campaigns"],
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
				children: [{ auth: true, href: "/settings/plus", title: "Settings" }],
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
