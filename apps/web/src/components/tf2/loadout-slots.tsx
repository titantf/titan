"use client";

// The six slots of a class: three weapons and three cosmetics. Pressing a
// slot opens it in the backpack; pressing a weapon slot also puts that
// weapon in the merc's hands.

import type { ClassCatalog } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";

import { Tf2EmptyTile, Tf2ItemTile } from "./item-tile";
import {
	type Kit,
	SLOTS,
	type SlotId,
	slotPick,
	type WeaponSlot,
} from "./loadout-kit";

export function LoadoutSlots({
	at,
	catalog,
	className,
	held,
	kit,
	onOpen,
}: {
	/** The slot open in the backpack. */
	at: SlotId;
	/** Null while the catalog loads. */
	catalog: ClassCatalog | null;
	className?: string;
	/** The weapon slot in the merc's hands. */
	held: WeaponSlot;
	kit: Kit;
	onOpen: (slot: SlotId) => void;
}) {
	return (
		<fieldset
			aria-label="Slots"
			className={cn("grid min-w-0 grid-cols-3 gap-1 sm:grid-cols-6", className)}
		>
			{SLOTS.map((slot) => {
				const pick = slotPick(catalog, kit, slot.id);
				const item = pick ? catalog?.items[String(pick.defindex)] : undefined;
				const inHand = slot.id === held;
				return (
					<button
						aria-label={`${slot.name}: ${item?.n ?? "empty"}${inHand ? ", in hand" : ""}`}
						aria-pressed={slot.id === at}
						className="group/slot flex min-w-0 flex-col gap-1.5 rounded-xl p-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-brand/15"
						key={slot.id}
						onClick={() => onOpen(slot.id)}
						type="button"
					>
						<span className="relative block">
							{item?.i ? (
								<Tf2ItemTile
									icon={item.i}
									name={item.n}
									paint={pick?.paint}
									slot={slot.name}
								/>
							) : (
								<Tf2EmptyTile>
									<PlusIcon aria-hidden className="size-5" />
								</Tf2EmptyTile>
							)}
							{inHand ? (
								<span className="absolute top-1 left-1 rounded-md bg-foreground px-1.5 py-0.5 font-semibold text-[10px] text-background leading-none">
									In hand
								</span>
							) : null}
						</span>
						<span className="min-w-0">
							<span className="block truncate font-medium text-[11px] text-muted-foreground uppercase tracking-wide group-aria-pressed/slot:text-brand-text">
								{slot.name}
							</span>
							<span className="block truncate font-medium text-sm">
								{item?.n ?? "Empty"}
							</span>
						</span>
					</button>
				);
			})}
		</fieldset>
	);
}
