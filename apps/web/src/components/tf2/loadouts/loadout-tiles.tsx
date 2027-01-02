"use client";

// The slots of a loadout card as item pictures (#7054). An item's name is on
// its card, on hover, on a tap and on keyboard focus; the slots have no picker
// here. A slot with nothing in it is an empty place, as on the game's own
// loadout screen: the player's own item goes there.

import type { ClassCatalog } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";

import { PictureLabel } from "@/components/core/picture-label";
import { CARD_ONLY } from "@/components/items/preview/hover-press";
import { Tf2ItemTile } from "@/components/items/tf2-item-tile";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";

import { kitEntry } from "../gold-items";
import { cardName, wornTone } from "../item-quality";
import {
	isCosmeticSlot,
	type KitItem,
	type SlotId,
	slotsFor,
} from "../loadout-kit";
import { RandomTile } from "../random-tile";
import { strangeLook } from "../strange-pick";
import { isTauntSlot } from "../taunt-slots";
import { useLookNames } from "../use-look-names";
import { wornFigure } from "../worn-figure";
import { wornLook } from "../worn-look";
import { type LoadoutPayload, payloadLoadout } from "./loadout-payload";

/** A slot of the card: an item, a random one (#2285), or nothing. */
export interface ShownSlot {
	id: SlotId;
	item: KitItem | undefined;
	name: string;
	random: boolean;
}

/** The slots of a card by their place on it, each in the game's order. */
export interface ShownSlots {
	/** On the right. */
	cosmetics: ShownSlot[];
	/** Only the ones in use, in a row under the merc. */
	taunts: ShownSlot[];
	/** On the left. */
	weapons: ShownSlot[];
}

export function shownSlots(payload: LoadoutPayload): ShownSlots {
	const { kit, random = {} } = payloadLoadout(payload, "");
	const dressed = kit ?? {};
	const shown: ShownSlots = { cosmetics: [], taunts: [], weapons: [] };
	const withTaunts = slotsFor(payload.class, dressed, true);
	for (const { id, name } of withTaunts) {
		const slot: ShownSlot = {
			id,
			item: random[id] ? undefined : dressed[id],
			name,
			random: random[id] !== undefined,
		};
		if (isCosmeticSlot(id)) {
			shown.cosmetics.push(slot);
		} else if (!isTauntSlot(id)) {
			shown.weapons.push(slot);
		} else if (slot.item || slot.random) {
			shown.taunts.push(slot);
		}
	}
	return shown;
}

/** The tile of one slot; it takes presses where the row it is in does not. */
function SlotTile({
	catalog,
	namesOf,
	slot: { id, item, name, random },
}: {
	catalog: ClassCatalog | null;
	namesOf: ReturnType<typeof useLookNames>;
	slot: ShownSlot;
}) {
	if (random) {
		const label = `${name}: random`;
		return (
			<span
				aria-label={label}
				className="pointer-events-auto block"
				role="img"
				title={label}
			>
				<RandomTile small />
			</span>
		);
	}
	// Measured while the icons are read: a block per tile.
	if (item && !catalog) {
		return <span className="aspect-square rounded-md" {...SKULLET_BLOCK} />;
	}
	const entry = item && catalog ? kitEntry(catalog, item) : undefined;
	if (!(item && entry?.i)) {
		return (
			<span
				aria-hidden
				className="aspect-square rounded-[min(16%,15px)] bg-background/20"
			/>
		);
	}
	const names = namesOf(id, item);
	const full = cardName(item, entry.n, names.skin);
	return (
		<button
			className="pointer-events-auto block min-w-0 rounded-[min(16%,15px)] outline-none focus-visible:ring-3 focus-visible:ring-ring"
			type="button"
			{...{ [CARD_ONLY]: "" }}
		>
			<PictureLabel label={`${name}: ${full}`}>
				<Tf2ItemTile
					className="bg-background/90 p-0.5"
					figure={wornFigure(catalog, item)}
					icon={names.picture ?? entry.i}
					look={wornLook(item, names, strangeLook(id, item))}
					name={full}
					paint={item.paint}
					// A cosmetic says what it is by itself.
					slot={isCosmeticSlot(id) ? undefined : name}
					small
					tone={wornTone(item)}
				/>
			</PictureLabel>
		</button>
	);
}

/** Some of a card's slots; a skeleton of them until the icons are read. */
export function LoadoutTiles({
	catalog,
	className,
	label,
	slots,
}: {
	/** Null while it loads: the tiles keep their places. */
	catalog: ClassCatalog | null;
	/** The grid's columns. */
	className?: string;
	/** What is loading, for screen readers. */
	label: string;
	slots: readonly ShownSlot[];
}) {
	const namesOf = useLookNames(catalog ? slots.map(({ item }) => item) : []);
	return (
		<LoadingPart label={label} loading={catalog === null}>
			<span className={cn("grid gap-1", className)}>
				{slots.map((slot) => (
					<SlotTile
						catalog={catalog}
						key={slot.id}
						namesOf={namesOf}
						slot={slot}
					/>
				))}
			</span>
		</LoadingPart>
	);
}
