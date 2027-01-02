"use client";

// A loadout to look at (#2031): the class in 3D on RED or BLU, between its
// weapons and its cosmetics (#7054), and its taunts. Pressing a weapon puts it in his hands, pressing a taunt plays
// it, and the pressed item says all it has on it.

import type { ClassCatalog, TeamId } from "@hype/tf-stage";
import { type ReactNode, useState } from "react";

import { CatalogFailed } from "@/components/tf2/catalog-failed";
import {
	hasTaunt,
	isWeaponSlot,
	type Kit,
	type KitItem,
	type SlotId,
	slotAt,
	slotsFor,
	starterKit,
} from "@/components/tf2/loadout-kit";
import type { LoadoutLink } from "@/components/tf2/loadout-link";
import { LoadoutPoster } from "@/components/tf2/loadout-poster";
import {
	slotSides,
	TauntSlots,
	useSlotItem,
} from "@/components/tf2/loadout-slots";
import {
	type RandomSlots,
	type RandomView,
	randomNote,
	randomTaunt,
	randomViews,
} from "@/components/tf2/random-slots";
import { isTauntSlot } from "@/components/tf2/taunt-slots";
import { MissingTaunts } from "@/components/tf2/titan-taunt-note";
import { useKitCatalog } from "@/components/tf2/use-kit-catalog";
import { wornWords } from "@/components/tf2/worn-look";

function ItemWords({
	catalog,
	pick,
	slot,
	team,
}: {
	catalog: ClassCatalog | null;
	pick: KitItem;
	slot: SlotId;
	team: TeamId;
}) {
	const item = useSlotItem(catalog, slot, pick, undefined, team);
	return item ? (
		<p aria-live="polite" className="text-pretty text-sm" role="status">
			{wornWords(item.full, item.look, pick.paint)}
		</p>
	) : null;
}

/** What a random slot does, for somebody who opened the loadout. */
function RandomWords({ view }: { view: RandomView }) {
	return (
		<p aria-live="polite" className="text-pretty text-sm" role="status">
			{randomNote(view)}. The game picks another item at every spawn.
		</p>
	);
}

const NO_KIT: Kit = {};
const NO_RANDOM: RandomSlots = {};

export function SharedItems({
	children,
	link,
	onTeam,
}: {
	/** Who made it and what can be done with it. */
	children: ReactNode;
	/** With the team it is shown on. */
	link: LoadoutLink;
	onTeam: (team: "blu" | "red") => void;
}) {
	const [held, setHeld] = useState(link.held);
	const [open, setOpen] = useState<SlotId | null>(null);
	const [taunting, setTaunting] = useState(false);
	const random = link.random ?? NO_RANDOM;
	const { catalog, state } = useKitCatalog(
		link.cls,
		true,
		hasTaunt(link.kit ?? NO_KIT) || randomTaunt(random)
	);
	const kit = link.kit ?? (catalog ? starterKit(catalog, link.cls) : NO_KIT);
	const slots = slotsFor(link.cls, kit, true).filter(
		({ id }) => kit[id] || random[id]
	);
	const views = randomViews({ catalog, dressed: { kit, random } });
	const view = open ? views[open] : undefined;
	const pick = open && !view ? kit[open] : undefined;
	const team = link.team ?? "red";
	const tiles = {
		at: open,
		catalog,
		held: slotAt(slots, held),
		kit,
		onOpen: (slot: SlotId) => {
			setOpen(slot);
			setTaunting(isTauntSlot(slot));
			if (isWeaponSlot(slot)) {
				setHeld(slot);
			}
		},
		random: views,
		slots,
		team,
	};
	return (
		<div className="grid gap-5 lg:grid-cols-2">
			<LoadoutPoster
				at={open}
				catalog={catalog}
				className="min-w-0 self-start lg:[@media(min-height:52rem)]:sticky lg:top-6"
				kit={kit}
				loadout={{ ...link, held }}
				onTaunting={setTaunting}
				onTeam={onTeam}
				slots={slotSides(tiles)}
				taunting={taunting}
			/>
			<div className="min-w-0 space-y-5">
				{children}
				{state === "failed" ? <CatalogFailed slot="primary" /> : null}
				{slots.length > 0 ? (
					<div className="space-y-3">
						<TauntSlots {...tiles} />
						<MissingTaunts kit={kit} />
						{view ? <RandomWords view={view} /> : null}
						{open && pick ? (
							<ItemWords
								catalog={catalog}
								pick={pick}
								slot={open}
								team={team}
							/>
						) : null}
					</div>
				) : null}
				<p className="text-pretty text-muted-foreground text-sm">
					{slots.length > 0
						? "Free to wear on Titan servers, whatever you own. You see the items on you there; nothing is added to your inventory."
						: "No items picked: the class wears its stock weapons."}
				</p>
			</div>
		</div>
	);
}
