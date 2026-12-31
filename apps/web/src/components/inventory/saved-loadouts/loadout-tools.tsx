"use client";

// Under the slots of a class (#2031): Randomize, Film it and Fetch my loadout,
// on what the class wears in this preset. A chunk of its own.

import type { WeaponClass } from "@hype/contracts/weapon-loadout";
import { cn } from "@hype/ui/lib/utils";

import { TOUCH_ROW } from "@/components/mvm/touch";
import { FilmIt } from "@/components/tf2/film-it";
import type { LoadoutLink } from "@/components/tf2/loadout-link";
import { LoadoutRandomizer } from "@/components/tf2/randomize/loadout-randomizer";
import { LOADOUT_PARTS } from "@/components/tf2/randomize/roll-loadout";
import { FetchLoadout } from "@/components/tf2/steam-loadout/fetch-loadout";
import { useSteamLoadout } from "@/components/tf2/steam-loadout/use-steam-loadout";
import { LOADOUT_PAGES } from "@/config/loadout-pages";

import { useOpenKit } from "./use-open-kit";

/** The class is the page's own choice, not the dice's. */
const PARTS = LOADOUT_PARTS.filter(({ id }) => id !== "class");
const BACK_TO = LOADOUT_PAGES.titan.path;

export function LoadoutTools({
	cls,
	loadout,
	preset,
}: {
	cls: WeaponClass;
	/** What the class wears. */
	loadout: LoadoutLink;
	preset: number;
}) {
	const open = useOpenKit({ cls, loadout, preset });
	const kit = loadout.kit ?? {};
	const steam = useSteamLoadout({
		loadout,
		open,
		said: `The ${cls.name} wears what you have equipped in TF2.`,
		skipEmpty: true,
	});
	return (
		<div className="flex flex-wrap items-start gap-2">
			<LoadoutRandomizer
				backTo={BACK_TO}
				className="flex-1 sm:flex-none"
				kit={kit}
				loadout={loadout}
				noKeys
				open={open}
				parts={PARTS}
			/>
			<FilmIt
				className={cn("flex-1 sm:flex-none", TOUCH_ROW)}
				// A random slot with no normal item has nothing to film.
				disabled={Object.keys(kit).length === 0}
				link={loadout}
			/>
			<FetchLoadout
				backTo={BACK_TO}
				cls={cls.id}
				hint={null}
				none="so nothing changed"
				steam={steam}
			/>
		</div>
	);
}
