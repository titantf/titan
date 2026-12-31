import {
	EggIcon,
	MapIcon,
	PawPrintIcon,
	SwordsIcon,
	TrophyIcon,
} from "lucide-react";

import type { NavChild } from "./nav-types";

/**
 * Everything about pets (#3608), the rows under Petdex in the menu. These pages
 * keep the ids of their first addresses, so menus players arranged themselves
 * stay as they were.
 */
export const PET_PAGES: NavChild[] = [
	{
		auth: true,
		href: "/pets/mine",
		icon: PawPrintIcon,
		id: "pets.mine",
		title: "My pets",
	},
	{
		// What comes out is random and paid, as with an egg (#2017).
		adultOnly: true,
		auth: true,
		href: "/pets/breeding",
		icon: EggIcon,
		id: "inventory.breeding",
		title: "Pet breeding",
	},
	{
		auth: true,
		href: "/pets/expeditions",
		icon: MapIcon,
		id: "pets.expeditions",
		title: "Expeditions",
	},
	{
		href: "/pets/stadiums",
		icon: SwordsIcon,
		id: "pets.stadiums",
		title: "Stadiums",
	},
	{
		href: "/pets/leaderboards",
		icon: TrophyIcon,
		id: "leaderboards.pets",
		longTitle: "Pet leaderboards",
		title: "Leaderboards",
	},
];
