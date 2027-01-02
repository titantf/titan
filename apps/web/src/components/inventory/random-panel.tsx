"use client";

// Sets a slot of the loadout page to Random (#2285): from everything the class
// can wear there, or from the player's own selection, where each item keeps
// the look the player gives it. Every change is saved at once, as a pick is.

import type { WeaponCounts } from "@hype/contracts/tf2-creations/active";
import {
	MAX_SELECTED,
	MAX_SELECTION,
} from "@hype/contracts/tf2-creations/random";
import type { ClassCatalog, TfClass } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { Tf2ItemTile, Tf2NameTile } from "@/components/items/tf2-item-tile";
import { ActionRow, FooterActions } from "@/components/site/footer-actions";
import { Backpack } from "@/components/tf2/backpack";
import { kitEntry, sameItem } from "@/components/tf2/gold-items";
import { cardName, wornName, wornTone } from "@/components/tf2/item-quality";
import {
	isWeaponSlot,
	type KitItem,
	type SlotId,
} from "@/components/tf2/loadout-kit";
import { PickDetails } from "@/components/tf2/pick-details";
import {
	everything,
	type RandomSlots,
	type RandomView,
	type SlotRandom,
} from "@/components/tf2/random-slots";
import { strangeLook } from "@/components/tf2/strange-pick";
import { isTauntSlot } from "@/components/tf2/taunt-slots";
import { useLookNames } from "@/components/tf2/use-look-names";
import { useOwnedTaunts } from "@/components/tf2/use-owned-taunts";
import { wornFigure } from "@/components/tf2/worn-figure";
import { wornLook } from "@/components/tf2/worn-look";
import { toast } from "@/lib/toast";

const NOTHING: SlotRandom = { from: "all", items: [] };

/** The selection of a slot as the player left it, and the looks of the items
 * they took out: both come back while the picker is open. */
export interface LeftSelection {
	items: readonly KitItem[];
	looks: readonly KitItem[];
}

interface PanelProps {
	catalog: ClassCatalog;
	cls: TfClass;
	/** What the player's Strange weapons counted. */
	counts: WeaponCounts | undefined;
	/** What this slot had before; undefined for nothing. */
	left: LeftSelection | undefined;
	/** What the slot gives when there is nothing to pick. */
	normal: KitItem | undefined;
	onLeft: (left: LeftSelection) => void;
	/** Undefined puts the normal item back. */
	onRandom: (picks: SlotRandom | undefined) => void;
	/** The random slots of the class. */
	random: RandomSlots;
	slot: SlotId;
	/** How the slot shows; undefined while it is not random. */
	view: RandomView | undefined;
}

/** The normal item of the slot in words. */
function normalName(
	catalog: ClassCatalog,
	slot: SlotId,
	normal: KitItem | undefined
): string {
	const entry = normal && kitEntry(catalog, normal);
	if (normal) {
		return entry ? wornName(normal, entry.n) : "the item you had here";
	}
	return isTauntSlot(slot) ? "no taunt" : "your own Steam item";
}

const selectedIn = (random: RandomSlots): number =>
	Object.values(random).reduce((sum, { items }) => sum + items.length, 0);

/** Why no more items can be ticked, or null. */
function fullText(random: RandomSlots, items: readonly KitItem[]) {
	if (items.length >= MAX_SELECTION) {
		return `A selection holds ${MAX_SELECTION} items. Take one out first.`;
	}
	return selectedIn(random) >= MAX_SELECTED
		? `The selections of a class hold ${MAX_SELECTED} items together. Take one out first.`
		: null;
}

const without = (items: readonly KitItem[], item: KitItem) =>
	items.filter((one) => !sameItem(one, item));

export function RandomPanel({
	catalog,
	cls,
	counts,
	left,
	normal,
	onLeft,
	onRandom,
	random,
	slot,
	view,
}: PanelProps) {
	const owned = useOwnedTaunts(isTauntSlot(slot));
	const [openItem, setOpenItem] = useState<KitItem | null>(null);
	const picks = random[slot];
	const items = picks?.items ?? left?.items ?? NOTHING.items;
	const looks = left?.looks ?? NOTHING.items;
	const instead = normalName(catalog, slot, normal);
	const at = openItem && items.find((one) => sameItem(one, openItem));

	const select = (next: readonly KitItem[]) =>
		onRandom({ from: "own", items: next });
	const remove = (item: KitItem) => {
		onLeft({ items, looks: [...without(looks, item), item] });
		select(without(items, item));
	};
	const toggle = (item: KitItem) => {
		if (items.some((one) => sameItem(one, item))) {
			remove(item);
			return;
		}
		const full = fullText(random, items);
		if (full) {
			toast.warning(full);
			return;
		}
		select([...items, looks.find((one) => sameItem(one, item)) ?? item]);
		setOpenItem(item);
	};

	return (
		<div className="space-y-4">
			<p className="text-pretty text-muted-foreground text-sm">
				The game picks another item for this slot every time you spawn.
				{isWeaponSlot(slot)
					? " In Mann vs. Machine a random weapon stays the same once the first wave starts, so your upgrades are never lost."
					: null}
			</p>
			<RadioGroup
				aria-label="What to pick from"
				className="sm:grid-cols-2"
				onValueChange={(from) =>
					onRandom({ from: from as SlotRandom["from"], items })
				}
				value={picks?.from ?? null}
			>
				<Source
					hint="All this class can wear here."
					label={`Everything (${everything(catalog, slot, owned)})`}
					value="all"
				/>
				<Source
					hint="Only the items you tick."
					label={`My selection (${items.length} of ${MAX_SELECTION})`}
					value="own"
				/>
			</RadioGroup>
			{view?.problem ? (
				<p
					className="flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-pretty text-sm"
					role="status"
				>
					<TriangleAlertIcon
						aria-hidden
						className="mt-0.5 size-4 shrink-0 text-warning"
					/>
					{view.problem === "empty"
						? `Nothing is selected yet. Until you tick an item, you wear ${instead}.`
						: `Nothing you selected can be worn with your other items. Until then, you wear ${instead}.`}
				</p>
			) : null}
			{picks ? (
				<FooterActions>
					<ActionRow
						label="Random"
						note={<p>Stop random goes back to {instead}.</p>}
					>
						<Button
							onClick={() => {
								onLeft({ items, looks });
								onRandom(undefined);
							}}
							variant="secondary"
						>
							Stop random
						</Button>
						{picks.from === "own" && at ? (
							<Button onClick={() => remove(at)} variant="outline">
								<Trash2Icon aria-hidden />
								Take out of my selection
							</Button>
						) : null}
					</ActionRow>
				</FooterActions>
			) : null}
			{picks?.from === "all" && items.length > 0 ? (
				<p className="text-pretty text-muted-foreground text-sm">
					An item of your selection keeps its look here too.
				</p>
			) : null}
			{picks?.from === "own" ? (
				<div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
					<Backpack
						catalog={catalog}
						counts={counts}
						key={slot}
						listClassName="max-h-[34dvh] md:max-h-[26rem]"
						onPick={(item) => item && toggle(item)}
						selection={items}
						slot={slot}
						team="red"
					/>
					<div className="min-w-0 space-y-5">
						<Selection
							at={at ?? null}
							catalog={catalog}
							counts={counts}
							items={items}
							onOpen={setOpenItem}
							slot={slot}
						/>
						{at ? (
							<PickDetails
								catalog={catalog}
								cls={cls}
								counts={counts}
								onChange={(next) => {
									select(items.map((one) => (sameItem(one, at) ? next : one)));
									setOpenItem(next);
								}}
								pick={at}
								slot={slot}
								team="red"
							/>
						) : null}
					</div>
				</div>
			) : null}
		</div>
	);
}

/** One of the two things a slot can pick from. */
function Source({
	hint,
	label,
	value,
}: {
	hint: ReactNode;
	label: string;
	value: SlotRandom["from"];
}) {
	const id = useId();
	return (
		<label
			className="flex cursor-pointer items-start gap-3 rounded-lg bg-tint p-3 has-data-checked:bg-tint-strong"
			htmlFor={id}
		>
			<RadioGroupItem className="mt-0.5" id={id} value={value} />
			<span className="min-w-0 text-sm">
				<span className="block font-medium">{label}</span>
				<span className="block text-muted-foreground">{hint}</span>
			</span>
		</label>
	);
}

/** The ticked items together. Pressing one opens what it has on. */
function Selection({
	at,
	catalog,
	counts,
	items,
	onOpen,
	slot,
}: {
	/** The item that is open. */
	at: KitItem | null;
	catalog: ClassCatalog;
	counts: WeaponCounts | undefined;
	items: readonly KitItem[];
	onOpen: (item: KitItem) => void;
	slot: SlotId;
}) {
	const namesOf = useLookNames(items);
	if (items.length === 0) {
		return (
			<p className="text-pretty text-muted-foreground text-sm">
				Tick the items to pick from. Each one can have its own look.
			</p>
		);
	}
	return (
		<fieldset
			aria-label="My selection"
			className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1"
		>
			{items.map((item) => {
				const entry = kitEntry(catalog, item);
				const names = namesOf(slot, item);
				const name = entry ? cardName(item, entry.n, names.skin) : "TF2 item";
				return (
					<button
						aria-label={name}
						aria-pressed={at !== null && sameItem(at, item)}
						className="min-w-0 rounded-lg p-1 outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring aria-pressed:bg-brand/20"
						key={`${item.defindex}-${item.australium ?? false}`}
						onClick={() => onOpen(item)}
						type="button"
					>
						{entry?.i ? (
							<Tf2ItemTile
								figure={wornFigure(catalog, item)}
								icon={names.picture ?? entry.i}
								look={wornLook(item, names, strangeLook(slot, item, counts))}
								name={name}
								paint={item.paint}
								small
								tone={wornTone(item)}
							/>
						) : (
							<Tf2NameTile name={name} />
						)}
					</button>
				);
			})}
		</fieldset>
	);
}
