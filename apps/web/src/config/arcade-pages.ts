import {
	BombIcon,
	CalendarCheckIcon,
	CherryIcon,
	CloverIcon,
	ClubIcon,
	CoinsIcon,
	FishIcon,
	GalleryHorizontalIcon,
	GiftIcon,
	Grid3x3Icon,
	LoaderPinwheelIcon,
	MountainIcon,
	MusicIcon,
	PickaxeIcon,
	RocketIcon,
	SpadeIcon,
	SproutIcon,
	TicketsIcon,
	TriangleIcon,
	VaultIcon,
} from "lucide-react";

import type { NavChild } from "./nav-types";

/**
 * The games of the Arcade, in the order of the menu (nav-groups-economy.ts).
 * Games of chance are 18+: hidden for under-18 players. Titan Farm, The
 * Climb, the Australium Mine, The Old Pond and Smissmas Sleigh Run are open to
 * everyone, and so is the Arcade page (#1753). Smissmas Sleigh Run stands first
 * in December and nowhere in the other months (the `sleigh` switch, #2046).
 */
export const ARCADE_CHILDREN: NavChild[] = [
	{
		href: "/arcade/sleigh",
		icon: GiftIcon,
		title: "Smissmas Sleigh Run",
	},
	{
		href: "/arcade/farm",
		icon: SproutIcon,
		title: "Titan Farm",
	},
	{
		href: "/arcade/climb",
		icon: MountainIcon,
		title: "The Climb",
	},
	{
		flag: "mine",
		href: "/arcade/mine",
		icon: PickaxeIcon,
		title: "Australium Mine",
	},
	{
		flag: "fishing",
		href: "/arcade/fishing",
		icon: FishIcon,
		title: "The Old Pond",
	},
	{
		adultOnly: true,
		href: "/arcade/daily",
		icon: CalendarCheckIcon,
		title: "Daily Games",
	},
	{
		adultOnly: true,
		href: "/arcade/fortune",
		icon: CloverIcon,
		title: "Fort Fortune",
	},
	{
		adultOnly: true,
		flag: "rhythm",
		href: "/arcade/rhythm",
		icon: MusicIcon,
		title: "Hold the Beat",
	},
	{
		adultOnly: true,
		href: "/arcade/coinflips",
		icon: CoinsIcon,
		title: "Coinflips",
	},
	{
		adultOnly: true,
		href: "/arcade/jackpot",
		icon: CherryIcon,
		title: "Jackpot",
	},
	{
		adultOnly: true,
		href: "/arcade/lottery",
		icon: TicketsIcon,
		title: "Lottery",
	},
	{
		adultOnly: true,
		flag: "bingo",
		href: "/arcade/bingo",
		icon: Grid3x3Icon,
		title: "Bingo",
	},
	{
		adultOnly: true,
		href: "/arcade/breakthesafe",
		icon: VaultIcon,
		title: "Break the Safe",
	},
	{
		adultOnly: true,
		flag: "roulette",
		href: "/arcade/roulette",
		icon: LoaderPinwheelIcon,
		title: "Roulette",
	},
	{
		adultOnly: true,
		flag: "blackjack",
		href: "/arcade/blackjack",
		icon: SpadeIcon,
		title: "Blackjack",
	},
	{
		adultOnly: true,
		flag: "poker",
		href: "/arcade/poker",
		icon: ClubIcon,
		title: "Poker",
	},
	{
		adultOnly: true,
		flag: "crash",
		href: "/arcade/crash",
		icon: RocketIcon,
		title: "Crash",
	},
	{
		adultOnly: true,
		flag: "mines",
		href: "/arcade/mines",
		icon: BombIcon,
		title: "Mines",
	},
	{
		adultOnly: true,
		flag: "plinko",
		href: "/arcade/plinko",
		icon: TriangleIcon,
		title: "Plinko",
	},
	{
		adultOnly: true,
		flag: "slide",
		href: "/arcade/slide",
		icon: GalleryHorizontalIcon,
		title: "Slide",
	},
];
