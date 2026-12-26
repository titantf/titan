"use client";

// The slots of a class: three weapons and three cosmetics, and under them its
// eight taunts. Pressing a slot opens it in the backpack; pressing a weapon
// slot also puts that weapon in the merc's hands. An empty slot is the
// player's own item in game; an empty taunt slot plays nothing. A random slot
// shows what the game put there last (#2285).

import type { WeaponCounts } from "@hype/contracts/tf2-creations/active";
import type { ClassCatalog, TeamId, TfClass } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PictureLabel } from "@/components/core/picture-label";

import type { Tf2Look } from "@/components/items/preview/tf2-lines";
import {
	Tf2EmptyTile,
	Tf2ItemTile,
	Tf2NameTile,
} from "@/components/items/tf2-item-tile";

import { ClassPortrait } from "./class-picker";
import { classTitle } from "./classes";
import { kitEntry } from "./gold-items";
import { cardName, wornName, wornTone } from "./item-quality";
import {
	isWeaponSlot,
	type Kit,
	type KitItem,
	type SlotId,
} from "./loadout-kit";
import { type RandomView, type RandomViews, randomNote } from "./random-slots";
import { NO_ROLL, RandomBadge, RandomNote, RandomTile } from "./random-tile";
import { rankedName, strangeLook } from "./strange-pick";
import { isTauntSlot } from "./taunt-slots";
import { useLookNames } from "./use-look-names";
import { type WornFigure, wornFigure } from "./worn-figure";
import { wornLook, wornWords } from "./worn-look";

/** Two rows on a phone, one from there up, by how many slots there are. */
const COLUMNS: Readonly<Record<number, string>> = {
	5: "grid-cols-3 sm:grid-cols-5",
	6: "grid-cols-3 sm:grid-cols-6",
	7: "grid-cols-4 sm:grid-cols-7",
	8: "grid-cols-4 sm:grid-cols-8",
};

/** Two rows at every width, for half a page (`narrow`). */
const TWO_ROWS: Readonly<Record<number, string>> = {
	5: "grid-cols-3",
	6: "grid-cols-3",
	7: "grid-cols-4",
	8: "grid-cols-4",
};

/** What a slot with no pick is, on its tile and for screen readers. */
const NO_PICK = { name: "Your own", says: "your own item" };
const NO_TAUNT = { name: "Empty", says: "empty" };

/** What a slot shows in place of its pick (#1726): a kept weapon, which goes
 * first in game, or the player's own Steam item. */
export interface SlotStandIn {
	name: string;
	/** Under the name. */
	note?: ReactNode;
	picture: ReactNode;
	/** The item in words, for screen readers. */
	says: string;
}

/** As many faces as fit under a slot; the rest is a number. */
const FACES = 4;

/** The other classes that wear the same item, small. */
export function ClassFaces({ classes }: { classes: readonly TfClass[] }) {
	const shown = classes.length > FACES + 1 ? classes.slice(0, FACES) : classes;
	const rest = classes.length - shown.length;
	return (
		<span aria-hidden className="flex items-center gap-0.5">
			{shown.map((cls) => (
				<span className="h-5 w-4 overflow-hidden rounded-sm bg-tint" key={cls}>
					<ClassPortrait cls={cls} />
				</span>
			))}
			{rest > 0 ? (
				<span className="text-[11px] text-muted-foreground tabular-nums">
					+{rest}
				</span>
			) : null}
		</span>
	);
}

interface Slot {
	id: SlotId;
	name: string;
}

interface SlotsProps {
	/** The other classes that wear the item of a slot. */
	alsoOn?: Readonly<Partial<Record<SlotId, readonly TfClass[]>>>;
	/** The slot open in the backpack; null when none is. */
	at: SlotId | null;
	/** Null while the catalog loads. */
	catalog: ClassCatalog | null;
	/** What the player's own Strange weapons counted. */
	counts?: WeaponCounts;
	/** The weapon slot in the merc's hands. */
	held: SlotId;
	/** With what the game put in a random slot last (shownKit). */
	kit: Kit;
	/** They have half a page: two rows of each at every width. */
	narrow?: boolean;
	onOpen: (slot: SlotId) => void;
	/** The slots set to Random. */
	random?: RandomViews;
	/** The slots his class has (slotsFor). */
	slots: readonly Slot[];
	standIns?: Readonly<Partial<Record<SlotId, SlotStandIn>>>;
	/** The team shown, for the colour a team paint leaves. */
	team: TeamId;
}

export function LoadoutSlots({ slots, ...shared }: SlotsProps) {
	const taunts = slots.filter(({ id }) => isTauntSlot(id));
	return (
		<div className="min-w-0 space-y-3">
			<SlotGrid
				{...shared}
				label="Slots"
				slots={slots.filter(({ id }) => !isTauntSlot(id))}
			/>
			{taunts.length > 0 ? (
				<div className="space-y-1">
					<p className="flex flex-wrap items-baseline gap-x-2 px-1.5 text-muted-foreground text-sm">
						<span className="font-medium text-foreground">Taunts</span>
						In game, !taunt opens these and !taunt 3 plays the third.
					</p>
					<SlotGrid {...shared} label="Taunts" slots={taunts} />
				</div>
			) : null}
		</div>
	);
}

function SlotGrid({
	alsoOn = {},
	at,
	catalog,
	counts,
	held,
	kit,
	label,
	narrow = false,
	onOpen,
	random = {},
	slots,
	standIns = {},
	team,
}: SlotsProps & { label: string }) {
	const columns = narrow ? TWO_ROWS : COLUMNS;
	return (
		<fieldset
			aria-label={label}
			className={cn(
				"grid min-w-0 gap-1",
				columns[slots.length] ?? "grid-cols-4"
			)}
		>
			{slots.map(({ id, name }) => (
				<SlotButton
					alsoOn={standIns[id] ? undefined : alsoOn[id]}
					catalog={catalog}
					counts={counts}
					held={id === held && isWeaponSlot(id)}
					key={id}
					name={name}
					onOpen={() => onOpen(id)}
					open={id === at}
					pick={pickShown(kit[id], random[id])}
					random={random[id]}
					slot={id}
					standIn={standIns[id]}
					team={team}
				/>
			))}
		</fieldset>
	);
}

/** An item as its slot shows it. */
export interface SlotItem {
	/** Its class with it on, for the card. */
	figure: WornFigure | undefined;
	/** Its full name, for the card. */
	full: string;
	icon: string | undefined;
	look: Tf2Look;
	/** The short one under the tile. */
	name: string;
}

/** The item of a slot: a skinned weapon by its skin and a picked quality in
 * front, "Strange Night Owl Scattergun", with the skin's picture when there
 * is one. */
export function useSlotItem(
	catalog: ClassCatalog | null,
	slot: SlotId,
	pick: KitItem | undefined,
	counts: WeaponCounts | undefined,
	team: TeamId
): SlotItem | undefined {
	const namesOf = useLookNames([pick]);
	const item = pick && catalog ? kitEntry(catalog, pick) : undefined;
	if (!(item && pick)) {
		return;
	}
	const names = namesOf(slot, pick);
	const strange = strangeLook(slot, pick, counts);
	return {
		figure: wornFigure(catalog, pick, team),
		full: rankedName(cardName(pick, item.n, names.skin), strange),
		icon: names.picture ?? item.i,
		look: wornLook(pick, names, strange),
		name: rankedName(wornName(pick, item.n, names.skin), strange),
	};
}

/** The colour of a picked quality, or of an Unusual, on the item's name, mixed
 * with the page's text colour so it reads in every theme; the text colour
 * itself without one. */
const nameColor = (pick: KitItem | undefined) =>
	pick && (pick.quality !== undefined || pick.unusual !== undefined)
		? {
				color: `color-mix(in oklab, ${wornTone(pick)} 60%, var(--foreground))`,
			}
		: undefined;

/** What a slot shows: a random one nothing until the game picked, and its
 * normal item while it has nothing to pick. */
const pickShown = (item: KitItem | undefined, random?: RandomView) =>
	random && !random.problem ? random.now : item;

/** What a slot with nothing to show is called. */
function emptyWords(slot: SlotId, random: RandomView | undefined) {
	if (random && !random.problem) {
		return NO_ROLL;
	}
	return isTauntSlot(slot) ? NO_TAUNT : NO_PICK;
}

/** A slot for screen readers: its item, and what else its tile shows. */
const slotWords = (
	words: string,
	{
		held,
		others,
		random,
	}: { held: boolean; others: string; random: RandomView | undefined }
): string =>
	[
		words,
		held ? "in hand" : "",
		random ? randomNote(random).toLowerCase() : "",
		others ? `also on ${others}` : "",
	]
		.filter(Boolean)
		.join(", ");

function SlotButton({
	alsoOn = [],
	catalog,
	counts,
	held,
	name,
	onOpen,
	open,
	pick,
	random,
	slot,
	standIn,
	team,
}: {
	alsoOn?: readonly TfClass[];
	catalog: ClassCatalog | null;
	counts: WeaponCounts | undefined;
	/** The weapon in the merc's hands. */
	held: boolean;
	name: string;
	onOpen: () => void;
	/** The slot open in the backpack. */
	open: boolean;
	pick: KitItem | undefined;
	random: RandomView | undefined;
	slot: SlotId;
	standIn: SlotStandIn | undefined;
	team: TeamId;
}) {
	const item = useSlotItem(catalog, slot, pick, counts, team);
	// A pick the item list has not named, or not yet, is still a pick.
	const picked = item?.name ?? (pick ? "TF2 item" : undefined);
	const words = item ? wornWords(item.full, item.look, pick?.paint) : picked;
	const others = alsoOn.map(classTitle).join(", ");
	const none = emptyWords(slot, random);
	const says = standIn?.says ?? words ?? none.says;
	return (
		<button
			aria-pressed={open}
			className="group/slot flex min-w-0 flex-col gap-1.5 rounded-xl p-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-brand/15"
			onClick={onOpen}
			type="button"
		>
			<PictureLabel
				label={`${name}: ${slotWords(says, { held, others, random })}`}
			>
				<span className="relative block">
					{standIn?.picture ?? (
						<SlotTile
							empty={
								none === NO_ROLL ? (
									<RandomTile />
								) : (
									<Tf2EmptyTile>
										{pick ? null : <PlusIcon aria-hidden className="size-5" />}
									</Tf2EmptyTile>
								)
							}
							item={item}
							pick={pick}
							slotName={name}
							team={team}
						/>
					)}
					{random ? <RandomBadge /> : null}
					{held ? (
						<span className="absolute top-1 left-1 rounded-md bg-foreground px-1.5 py-0.5 font-semibold text-[10px] text-background leading-none">
							In hand
						</span>
					) : null}
				</span>
				<span className="min-w-0">
					<span className="block truncate font-medium text-[11px] text-muted-foreground uppercase tracking-wide group-aria-pressed/slot:text-brand-text">
						{name}
					</span>
					<span
						className="line-clamp-3 break-words font-medium text-sm leading-tight lg:line-clamp-2"
						style={standIn ? undefined : nameColor(pick)}
					>
						{standIn?.name ?? picked ?? none.name}
					</span>
					{standIn?.note}
					{random ? <RandomNote className="mt-0.5" view={random} /> : null}
				</span>
				{others ? <ClassFaces classes={alsoOn} /> : null}
			</PictureLabel>
		</button>
	);
}

function SlotTile({
	empty,
	item,
	pick,
	slotName,
	team,
}: {
	/** The tile of a slot with nothing to show. */
	empty: ReactNode;
	item: SlotItem | undefined;
	pick: KitItem | undefined;
	slotName: string;
	team: TeamId;
}) {
	if (item?.icon) {
		return (
			<Tf2ItemTile
				figure={item.figure}
				icon={item.icon}
				look={item.look}
				name={item.full}
				paint={pick?.paint}
				slot={slotName}
				team={team}
				tone={pick && wornTone(pick)}
			/>
		);
	}
	if (item) {
		return <Tf2NameTile name={item.name} />;
	}
	return empty;
}
