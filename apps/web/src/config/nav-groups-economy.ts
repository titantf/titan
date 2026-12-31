import {
	ArrowDownUpIcon,
	ArrowLeftRightIcon,
	BadgePercentIcon,
	BriefcaseBusinessIcon,
	CalendarCheckIcon,
	CirclePlusIcon,
	CrosshairIcon,
	CrownIcon,
	FlagIcon,
	FlameIcon,
	FlaskConicalIcon,
	Gamepad2Icon,
	GemIcon,
	GiftIcon,
	HammerIcon,
	HandshakeIcon,
	HeartIcon,
	LandmarkIcon,
	LibraryBigIcon,
	LibraryIcon,
	MedalIcon,
	MilestoneIcon,
	PackageIcon,
	PackageOpenIcon,
	PackageSearchIcon,
	PaintbrushIcon,
	PaletteIcon,
	PawPrintIcon,
	ReceiptTextIcon,
	ScrollIcon,
	ScrollTextIcon,
	SendIcon,
	ShieldIcon,
	ShirtIcon,
	ShoppingBagIcon,
	ShoppingCartIcon,
	StoreIcon,
	SwordsIcon,
	TicketIcon,
	TimerIcon,
	TrophyIcon,
	TruckIcon,
	UsersIcon,
	WalletCardsIcon,
} from "lucide-react";

import { ARCADE_CHILDREN } from "./arcade-pages";
import { MARKET_CHILDREN } from "./market-pages";
import type { NavGroup } from "./nav-types";
import { PET_PAGES } from "./pet-pages";

/** The Economy group of the menu (#1635): trades, games, items and gems. */
export const economyNavGroup: NavGroup = {
	items: [
		{
			// Trades between players are the Outpost's, right below.
			children: MARKET_CHILDREN,
			href: "/market",
			icon: StoreIcon,
			title: "Market",
		},
		{
			children: [
				{
					auth: true,
					href: "/outpost/new",
					icon: CirclePlusIcon,
					title: "New trade",
				},
				{
					auth: true,
					href: "/trading",
					icon: ArrowLeftRightIcon,
					// An offer starts from a profile or an item; the empty offer
					// page is out of the rail (#1334).
					pages: [
						{
							auth: true,
							href: "/trading/new",
							icon: SendIcon,
							paletteOnly: true,
							title: "New trade offer",
						},
					],
					title: "Trade offers",
				},
			],
			href: "/outpost",
			icon: HandshakeIcon,
			id: "outpost",
			title: "Outpost",
		},
		{
			children: ARCADE_CHILDREN,
			// Giveaways is below this address, but a row of its own (#1523).
			apart: ["/arcade/giveaways"],
			href: "/arcade",
			icon: Gamepad2Icon,
			title: "Arcade",
		},
		{
			// Under /arcade and 18+ like every game of chance there, but a row of
			// its own, right under that one (#1523).
			adultOnly: true,
			href: "/arcade/giveaways",
			icon: GiftIcon,
			title: "Giveaways",
		},
		{
			children: [
				// The four big tabs (#1667, #1655). The market keeps the id of its first
				// address, so menus players arranged themselves stay as they were.
				{
					href: "/contracts/market",
					icon: BriefcaseBusinessIcon,
					id: "contracts.bounties",
					longTitle: "Contract market",
					title: "Market",
				},
				{
					href: "/contracts/side",
					icon: TimerIcon,
					longTitle: "Side Hustle contracts",
					title: "Side Hustle",
				},
				{
					href: "/contracts/elite",
					icon: CrownIcon,
					longTitle: "Elite Class contracts",
					title: "Elite",
				},
				{
					href: "/contracts/guild",
					icon: ShieldIcon,
					longTitle: "Guild contracts",
					title: "Guild",
				},
				// A tab of the Contracts page and in the search, out of the rail (#1334).
				{
					href: "/contracts/daily",
					icon: CalendarCheckIcon,
					longTitle: "Daily contracts",
					paletteOnly: true,
					title: "Daily",
				},
				{
					href: "/contracts/campaign",
					icon: FlagIcon,
					longTitle: "Campaign contracts",
					title: "Campaign",
				},
				{
					href: "/contracts/community",
					icon: UsersIcon,
					longTitle: "Community contracts",
					title: "Community",
				},
				{
					href: "/contracts/team",
					icon: SwordsIcon,
					longTitle: "Team contracts",
					title: "Team",
				},
				{
					href: "/win-run",
					icon: TrophyIcon,
					title: "Win run",
				},
				{
					href: "/hire",
					icon: HandshakeIcon,
					longTitle: "Player hire",
					title: "Hire",
				},
			],
			href: "/contracts",
			icon: ScrollIcon,
			title: "Contracts",
		},
		{
			href: "/battlepass",
			icon: MedalIcon,
			title: "Battle Passes",
		},
		{
			auth: true,
			children: [
				{
					auth: true,
					href: "/collection",
					icon: LibraryIcon,
					title: "Collection",
				},
				{
					auth: true,
					href: "/wishlist",
					icon: HeartIcon,
					title: "Wishlist",
				},
				{
					auth: true,
					href: "/inventory/medals",
					icon: MedalIcon,
					title: "Medals",
				},
				{
					auth: true,
					href: "/inventory/cards",
					icon: WalletCardsIcon,
					title: "Cards",
				},
				{
					auth: true,
					href: "/chemistry",
					icon: FlaskConicalIcon,
					title: "Chemistry",
				},
				{
					href: "/blueprints",
					icon: HammerIcon,
					title: "Blueprints",
				},
				{
					auth: true,
					href: "/inventory/search",
					icon: PackageSearchIcon,
					title: "Find items",
				},
				{
					auth: true,
					href: "/mileage",
					icon: MilestoneIcon,
					title: "Mileage",
				},
				{
					auth: true,
					href: "/inventory/tickets",
					icon: TicketIcon,
					id: "bank.tickets",
					title: "Reward tickets",
				},
			],
			href: "/inventory",
			icon: PackageIcon,
			title: "Inventory",
		},
		{
			children: PET_PAGES,
			href: "/pets",
			icon: PawPrintIcon,
			title: "Petdex",
		},
		{
			href: "/weapons",
			icon: CrosshairIcon,
			title: "Weapondex",
		},
		{
			auth: true,
			href: "/loadout",
			icon: ShirtIcon,
			title: "Loadout",
		},
		{
			auth: true,
			children: [
				{
					auth: true,
					href: "/bank/exchange",
					icon: ArrowDownUpIcon,
					title: "Exchange",
				},
				{
					// Shows once the bot takes orders (the `withdraw` switch).
					auth: true,
					href: "/bank/withdraw",
					icon: PackageOpenIcon,
					title: "Withdraw items",
				},
				{
					auth: true,
					href: "/bank/coloured-gems",
					icon: GemIcon,
					title: "Coloured gems",
				},
				{
					auth: true,
					href: "/orders",
					icon: ReceiptTextIcon,
					title: "Orders",
				},
				{
					auth: true,
					href: "/bank/history",
					icon: ScrollTextIcon,
					title: "Ledger",
				},
			],
			href: "/bank",
			icon: LandmarkIcon,
			tabTitle: "Overview",
			title: "Bank",
		},
		{
			children: [
				// The Shop's cart button opens it; out of the rail (#1334).
				{
					auth: true,
					href: "/cart",
					icon: ShoppingCartIcon,
					paletteOnly: true,
					title: "Cart",
				},
				{
					href: "/items",
					icon: LibraryBigIcon,
					title: "Item Catalog",
				},
				{
					href: "/supply",
					icon: TruckIcon,
					title: "Supply Store",
				},
				{
					href: "/gifts",
					icon: GiftIcon,
					title: "Gifts",
				},
				{
					auth: true,
					href: "/promotions",
					icon: BadgePercentIcon,
					title: "Promotions",
				},
			],
			href: "/shop",
			icon: ShoppingBagIcon,
			title: "Shop",
		},
		{
			children: [
				{
					auth: true,
					href: "/loadout/website",
					icon: PaletteIcon,
					id: "personalize",
					shortcut: true,
					title: "Personalize",
				},
				{
					href: "/theme",
					icon: PaintbrushIcon,
					title: "Theme designer",
				},
			],
			href: "/plus",
			icon: CrownIcon,
			title: "Titan+",
		},
		{
			auth: true,
			href: "/dailies",
			icon: CalendarCheckIcon,
			title: "Dailies",
		},
		{
			href: "/rebirth",
			icon: FlameIcon,
			title: "Rebirth",
		},
	],
	title: "Economy",
};
