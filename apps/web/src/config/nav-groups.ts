import {
	BellIcon,
	CastleIcon,
	GavelIcon,
	HammerIcon,
	HeartIcon,
	HistoryIcon,
	HouseIcon,
	ImagesIcon,
	InfoIcon,
	LayersIcon,
	MailIcon,
	MegaphoneIcon,
	MessageCircleIcon,
	MessageSquareIcon,
	MessagesSquareIcon,
	NewspaperIcon,
	PaintbrushIcon,
	PaletteIcon,
	RocketIcon,
	ScaleIcon,
	ScrollIcon,
	SearchIcon,
	SmileIcon,
	SwordIcon,
	SwordsIcon,
	TagIcon,
	TrophyIcon,
	UserCheckIcon,
	UsersIcon,
	VoteIcon,
} from "lucide-react";

import { EXTERNAL_LINKS } from "@/lib/external-links";

import { LEADERBOARD_CHILDREN } from "./leaderboard-pages";
import { eventsNavItem } from "./nav-events";
import { economyNavGroup } from "./nav-groups-economy";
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
					{
						href: "/activity",
						icon: NewspaperIcon,
						signedOut: true,
						title: "Feed",
					},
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
				// The community votes are a tab of the forum (#1923); votes on
				// items stay in the Workshop. The ids are the ones saved menus hold.
				children: [
					{
						href: "/forum/votes",
						icon: VoteIcon,
						id: "votes",
						keywords: ["polls"],
						title: "Votes",
					},
					{
						auth: true,
						href: "/forum/votes/mine",
						icon: UserCheckIcon,
						id: "votes.mine",
						title: "My votes",
					},
				],
				href: "/forum",
				icon: MessagesSquareIcon,
				title: "Forum",
			},
			{
				// One list of everything new (#1962); the blog has its own page.
				children: [
					{
						href: "/titan-2",
						icon: RocketIcon,
						keywords: ["major update", "titan 2", "update", "launch"],
						title: "TITAN 2.0",
					},
					{
						href: "/blog",
						icon: NewspaperIcon,
						keywords: ["news", "articles"],
						title: "Blog",
					},
					{
						href: "/return-of-the-legends",
						icon: SwordsIcon,
						keywords: ["major update", "legends", "legend hunt", "update"],
						title: "Return of the Legends",
					},
				],
				href: "/updates",
				icon: MegaphoneIcon,
				keywords: [
					"news",
					"what's new",
					"changelog",
					"releases",
					"release notes",
					"patches",
					"patch notes",
				],
				title: "Updates",
			},
			{
				children: [
					{
						auth: true,
						href: "/messages",
						icon: MailIcon,
						keywords: ["private messages", "direct messages", "dm", "inbox"],
						title: "Messages",
					},
				],
				href: "/chat",
				icon: MessageSquareIcon,
				title: "Chat",
			},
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
						icon: TagIcon,
						keywords: ["title of the day", "region owners"],
						title: "Titles",
					},
				],
				href: "/leaderboards",
				icon: TrophyIcon,
				keywords: ["ranks", "rankings", "top players"],
				title: "Leaderboards",
			},
			eventsNavItem,
			{
				children: [
					{
						href: "/workshop/collections",
						icon: LayersIcon,
						keywords: ["map packs", "sets"],
						longTitle: "Workshop collections",
						title: "Collections",
					},
					{
						href: "/workshop/contracts",
						icon: ScrollIcon,
						keywords: ["player contracts", "escrow"],
						title: "Workshop contracts",
					},
					{
						href: "/workshop/balance",
						icon: ScaleIcon,
						keywords: [
							"x1000",
							"weapon stats",
							"attributes",
							"suggest",
							"subtitles",
						],
						longTitle: "Weapon balance votes",
						title: "Weapon votes",
					},
					{
						href: "/workshop/designer",
						icon: PaintbrushIcon,
						keywords: [
							"make a name tag",
							"paint",
							"dye",
							"sound",
							"make an item",
						],
						title: "Item Designer",
					},
					{
						auth: true,
						href: "/workshop/favourites",
						icon: HeartIcon,
						longTitle: "Workshop favourites",
						title: "Favourites",
					},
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
				title: "Guilds",
			},
			{ href: "/emotes", icon: SmileIcon, title: "Emotes" },
			{
				// The two picture walls; each is a tab of the other.
				children: [
					{
						href: "/history",
						icon: HistoryIcon,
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
				href: "/contests",
				icon: PaletteIcon,
				keywords: ["contest", "competition", "banner", "avatar frame", "vote"],
				title: "Art contests",
			},
			{
				href: "/tournament",
				icon: SwordIcon,
				keywords: ["tournament", "battle", "rounds", "final", "compete"],
				title: "Battle of Titan.TF",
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
	economyNavGroup,
	...siteNavGroups,
];
