"use client";

// A class in 3D in a loadout, on RED or BLU, playing a taunt of the loadout
// when asked, with a line on what the 3D does not draw yet. The Builder and the
// page of a shared loadout (#2031) both show this.

import { type ClassCatalog, catalogItem } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";

import { TeamToggle } from "@/components/tf2-scene/screen/team-toggle";

import {
	type Kit,
	mercSpec,
	notDrawn,
	type SlotId,
	withTaunt,
} from "./loadout-kit";
import type { LoadoutLink } from "./loadout-link";
import type { StageSides } from "./loadout-stage";
import { MercPoster } from "./merc-poster";
import { isTauntSlot, TAUNT_SLOTS, type TauntSlot } from "./taunt-slots";
import { useTauntClip } from "./use-taunt-clip";

export function LoadoutPoster({
	at,
	catalog,
	className,
	kit,
	loadout,
	onTaunting,
	onTeam,
	slots,
	taunting,
}: {
	/** The open slot: he shows its taunt, else the first one. */
	at: SlotId | null;
	/** Null while the item list loads. */
	catalog: ClassCatalog | null;
	className?: string;
	/** What the class wears: the loadout's picks, or its starter hat. */
	kit: Kit;
	loadout: LoadoutLink;
	onTaunting: (on: boolean) => void;
	onTeam: (team: "blu" | "red") => void;
	/** On both sides of him (slotSides). */
	slots?: StageSides;
	/** Plays the taunt, once there is one. */
	taunting: boolean;
}) {
	const { cls, effect, held, name, team = "red" } = loadout;
	const shown: TauntSlot =
		at && isTauntSlot(at)
			? at
			: (TAUNT_SLOTS.find((slot) => kit[slot]) ?? "taunt");
	const danced = kit[shown];
	const taunt = useTauntClip(cls, danced?.defindex);
	const posed = mercSpec(catalog, cls, loadout.kit, held, effect, team);
	const tauntItem = catalog && danced && catalogItem(catalog, danced.defindex);
	const played =
		danced && tauntItem
			? { defindex: danced.defindex, entry: tauntItem }
			: undefined;
	const spec =
		taunting && taunt.clip ? withTaunt(posed, taunt.clip, played) : posed;
	const missing = catalog
		? notDrawn(catalog, kit, taunt.loading || taunt.clip !== undefined, shown)
		: [];
	return (
		<div className={cn("space-y-2", className)}>
			<MercPoster
				name={name}
				slots={slots}
				spec={spec}
				taunt={
					taunt.clip && tauntItem
						? {
								name: tauntItem.n,
								onPlaying: onTaunting,
								playing: taunting,
							}
						: undefined
				}
			/>
			<TeamToggle className="justify-center" onChange={onTeam} team={team} />
			{missing.length > 0 ? (
				<p className="text-pretty text-center text-muted-foreground text-sm">
					Not in 3D yet: {missing.join(", ")}. The loadout still has{" "}
					{missing.length === 1 ? "it" : "them"}.
				</p>
			) : null}
		</div>
	);
}
