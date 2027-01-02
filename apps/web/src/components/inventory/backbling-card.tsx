"use client";

// The Backbling next to the cosmetics (#7004): the card of a TF2 slot with the
// player's own titan.tf item in it. Pressing it opens the slot's window.

import { plainText } from "@hype/contracts/colour-codes";
import { PlusIcon } from "lucide-react";

import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { Tf2EmptyTile } from "@/components/items/tf2-item-tile";
import { classTitle } from "@/components/tf2/classes";
import { NO_ROLL, RandomTile } from "@/components/tf2/random-tile";
import { SlotCard } from "@/components/tf2/slot-card";

import type { ShownSlot } from "./loadout-changes";
import {
	EMPTY_POOL_WARNING,
	isEmptyRandom,
	slotItem,
	slotText,
} from "./loadout-slot-tile";
import { alsoOn } from "./spread/slot-classes";
import { useLoadout } from "./use-loadout";

/** The Backbling slot on the loadout page. */
export interface BackSlot {
	/** Its card is next to the cosmetics; a filter leaves it in the lists. */
	card: boolean;
	/** The preset, or the layer of the class on screen. */
	layer: number;
	/** A shuffle leaves it alone. */
	locked: boolean;
	onPick: () => void;
	slot: ShownSlot;
}

/** The card's heading already says "Backbling", and a phone's card is narrow. */
const KIND = /^Backbling: /;

/** What a random slot picks from. */
function poolNote(slot: ShownSlot): string {
	if (isEmptyRandom(slot)) {
		return EMPTY_POOL_WARNING;
	}
	const count = slot.poolSize ?? 0;
	return `Random from ${count} ${count === 1 ? "favourite" : "favourites"}`;
}

function CardNote({ locked, slot }: Pick<BackSlot, "locked" | "slot">) {
	const item = slotItem(slot);
	const says = [
		slot.shared ? "For all classes" : "",
		locked ? "Locked" : "",
	].filter(Boolean);
	return (
		<>
			{item ? <QualityTag quality={item.quality} /> : null}
			{slot.random ? (
				<span
					className={
						isEmptyRandom(slot)
							? "block text-[11px] text-warning leading-tight"
							: "block text-[11px] text-muted-foreground leading-tight"
					}
				>
					{poolNote(slot)}
				</span>
			) : null}
			{says.length > 0 ? (
				<span className="block text-[11px] text-muted-foreground leading-tight">
					{says.join(", ")}
				</span>
			) : null}
		</>
	);
}

export function BackblingCard({ layer, locked, onPick, slot }: BackSlot) {
	const { data } = useLoadout();
	const others = data ? alsoOn(data, layer, slot) : [];
	const item = slotItem(slot);
	const label = [
		slotText(slot),
		slot.random ? poolNote(slot) : "",
		slot.shared ? "for all classes" : "",
		locked ? "locked" : "",
		others.length > 0 ? `also on ${others.map(classTitle).join(", ")}` : "",
	];
	const none = slot.random ? NO_ROLL.name : "Empty";
	const empty = slot.random ? (
		<RandomTile />
	) : (
		<Tf2EmptyTile>
			<PlusIcon aria-hidden className="size-5" />
		</Tf2EmptyTile>
	);
	return (
		<SlotCard
			alsoOn={others}
			beside
			item={item ? plainText(item.name).replace(KIND, "") : none}
			label={label.filter(Boolean).join(", ")}
			name={slot.label}
			note={<CardNote locked={locked} slot={slot} />}
			onOpen={onPick}
			picture={
				item ? (
					<ItemTile item={item} size="fill" sizes="96px" tooltip={false} />
				) : (
					empty
				)
			}
			random={slot.random}
		/>
	);
}
