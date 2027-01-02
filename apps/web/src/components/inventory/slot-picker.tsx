"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { MENTION_SOUND_SLOT_ID } from "@hype/contracts/mention-sounds";
import { isMiniHatType } from "@hype/contracts/mini-hat-type";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { petLinesByBars } from "@hype/contracts/pets/words";
import { classOfLayer, presetOfLayer } from "@hype/contracts/preset-ids";
import { unusualLine } from "@hype/contracts/unusual-effects";
import { weaponClassOf } from "@hype/contracts/weapon-loadout";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import {
	CircleSlashIcon,
	DicesIcon,
	LockIcon,
	LockOpenIcon,
	ShuffleIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ItemPickerDialog } from "@/components/items/picker/item-picker";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { presetTitle } from "./equip-words";
import { INVENTORY_KEY } from "./hooks";
import { isFilled, type ShownSlot, type SlotChange } from "./loadout-changes";
import { EMPTY_POOL_WARNING } from "./loadout-slot-tile";
import { MentionSoundChoices } from "./mention-sound-choices";
import { canShuffle, PICKED_SLOTS } from "./shuffle-slots";
import { SlotSpreadPanel, SlotSpreadRow } from "./spread/slot-spread";
import type { SpreadStart } from "./spread/spread-item";
import type { InventoryRow } from "./types";
import { useLoadout, usePresetName, useSaveSlots } from "./use-loadout";
import { useEditPreset } from "./use-presets";
import { wornTiles } from "./worn-tile";

/**
 * Empty slot, Random item (not in PICKED_SLOTS), and the shuffle of this slot
 * and its lock (#2024), above the items like their own tiles.
 */
function SlotChoices({
	forClass,
	locked,
	noFavourites,
	onChange,
	onLock,
	onShuffle,
	random,
	shared,
	tip,
}: {
	/** The picks of one class are on screen, not those of every class. */
	forClass: boolean;
	locked: boolean;
	noFavourites: boolean;
	onChange: (body: SlotChange["body"]) => void;
	onLock: () => void;
	/** Undefined for a slot a shuffle never changes. */
	onShuffle?: () => void;
	random: boolean;
	/** The class has no pick of its own here. */
	shared: boolean;
	tip?: string;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			{tip ? <p className="text-sm">{tip}</p> : null}
			<div className="grid grid-cols-2 gap-2">
				<Button
					disabled={shared}
					onClick={() => onChange(null)}
					variant="outline"
				>
					<CircleSlashIcon aria-hidden="true" />
					{forClass ? "As all classes" : "Empty slot"}
				</Button>
				{random ? (
					<Button onClick={() => onChange({ random: true })} variant="outline">
						<ShuffleIcon aria-hidden="true" />
						Random item
					</Button>
				) : null}
				{onShuffle ? (
					<>
						<Button disabled={locked} onClick={onShuffle} variant="outline">
							<DicesIcon aria-hidden="true" />
							Shuffle this slot
						</Button>
						<Button aria-pressed={locked} onClick={onLock} variant="outline">
							{locked ? (
								<LockIcon aria-hidden="true" />
							) : (
								<LockOpenIcon aria-hidden="true" />
							)}
							{locked ? "Locked" : "Lock"}
						</Button>
					</>
				) : null}
			</div>
			{random ? (
				<p className="text-muted-foreground text-xs">
					Random item picks one of your favourite items that fit this slot, and
					again every time you connect.
					{noFavourites ? (
						<span className="text-warning"> {EMPTY_POOL_WARNING}</span>
					) : null}
				</p>
			) : null}
		</div>
	);
}

/** What tells two tiles of one item apart, under its name (#1621). */
const lineOf = (row: InventoryRow): string | null =>
	[
		row.level ? `Level ${row.level}` : "",
		...(row.pet ? petLinesByBars(row.pet) : []),
		// Each hat is a copy of its own, and only its effect tells two apart.
		row.unusual && isMiniHatType(row.type) ? unusualLine(row.unusual) : "",
		row.favourite ? "Favourite" : "",
	]
		.filter(Boolean)
		.join(", ") || null;

/**
 * "Select item to equip" for one loadout slot (#158, #937): the site's
 * shared item picker with search, filters and sort, plus Empty slot and
 * Random item. A tap closes it with the item in its
 * slot; the save follows (`useSaveSlots`). A chunk of its own: loadout-manager.tsx
 * loads it when a slot is first pressed.
 */
export function SlotPicker({
	target,
	onClose,
	onShuffle,
}: {
	/** Shuffles this one slot of the preset on screen. */
	onShuffle: (slots: number[]) => void;
	target: {
		/** The preset, or the layer of one class of it. */
		preset: number;
		slot: ShownSlot;
		/** How the slot is used in game, above the choices. */
		tip?: string;
	} | null;
	onClose: () => void;
}) {
	const category = target?.slot.category ?? "";
	const options = useQuery({
		enabled: Boolean(target),
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>("/api/inventory/loadout/options", {
				category,
			}),
		queryKey: [...INVENTORY_KEY, "loadout-options", category],
	});

	// A medal in the Badge slot's list is worn as itself, never at random.
	const favourites = options.data
		? new Set(
				options.data.items
					.filter((row) => row.favourite && row.type !== MEDAL_ITEM_TYPE)
					.map((row) => row.itemId)
			).size
		: null;

	const save = useSaveSlots(([slot]) => {
		if (slot?.random && slot.poolSize === 0) {
			toast.warning(EMPTY_POOL_WARNING);
		} else if (slot?.random && slot.rolled) {
			toast.success(
				`Random Item: ${slot.rolled.quality} ${plainText(slot.rolled.name)} for now`
			);
		}
	});
	const apply = (change: Omit<SlotChange, "slot">) => {
		if (target) {
			const { preset, slot } = target;
			save.mutate({ changes: [{ ...change, slot }], preset });
			onClose();
		}
	};
	const kind = itemTypeName(category);
	const holds = Boolean(target?.slot.item || target?.slot.random);
	/** A free sound plays while the slot is empty. */
	const pickFreeSound = () =>
		holds ? apply({ body: null, poolSize: favourites }) : onClose();
	const nameOf = usePresetName();
	const edit = useEditPreset();
	// The choice of classes is of the slot it was opened from.
	const [spread, setSpread] = useState<{
		of: typeof target;
		start: SpreadStart;
	} | null>(null);
	const presets = useLoadout().data?.presets;
	const preset = presetOfLayer(target?.preset ?? 0);
	const locks = presets?.find(({ id }) => id === preset)?.locks ?? [];
	const forClass = weaponClassOf(classOfLayer(target?.preset ?? 0));
	const slotId = target?.slot.slot ?? -1;
	const locked = locks.includes(slotId);

	return (
		<ItemPickerDialog
			actions={
				target && isFilled(target.slot) ? (
					<SlotSpreadRow
						layer={target.preset}
						onChoose={(start) => setSpread({ of: target, start })}
						slot={slotId}
					/>
				) : undefined
			}
			// The server's order: Unusual copies first, then the rarest (#1724).
			defaultSort="given"
			description={
				target
					? [
							target.slot.label,
							presetTitle(nameOf(target.preset)),
							...(forClass ? [forClass.name] : []),
						].join(" · ")
					: null
			}
			empty={
				<p className="text-muted-foreground text-sm">
					{target?.slot.slot === PET_SLOT_ID ? (
						<>
							You have no pet yet. Hatch one from a{" "}
							<Link
								className="underline underline-offset-2"
								href="/shop?q=Pet+Egg"
							>
								Pet Egg
							</Link>
							.
						</>
					) : (
						`You do not own any ${kind} items.`
					)}
				</p>
			}
			error={options.error}
			instead={
				target && spread?.of === target ? (
					<SlotSpreadPanel
						layer={target.preset}
						onBack={() => setSpread(null)}
						slot={slotId}
						start={spread.start}
					/>
				) : undefined
			}
			items={options.data?.items}
			lead={
				<>
					{/* The free sound is one choice for the whole account. */}
					{slotId === MENTION_SOUND_SLOT_ID && !forClass ? (
						<div className="pb-3">
							<MentionSoundChoices inUse={!holds} onPick={pickFreeSound} />
						</div>
					) : null}
					<SlotChoices
						forClass={forClass !== undefined}
						locked={locked}
						noFavourites={favourites === 0}
						onChange={(body) => apply({ body, poolSize: favourites })}
						onLock={() =>
							edit.mutate({
								change: {
									locks: locked
										? locks.filter((one) => one !== slotId)
										: [...locks, slotId],
								},
								id: preset,
							})
						}
						onShuffle={
							canShuffle(slotId)
								? () => {
										onShuffle([slotId]);
										onClose();
									}
								: undefined
						}
						random={!PICKED_SLOTS.includes(slotId)}
						shared={target?.slot.shared === true}
						tip={target?.tip}
					/>
				</>
			}
			loading={options.isPending}
			meta={lineOf}
			onOpenChange={(open) => (open ? null : onClose())}
			onRetry={() => options.refetch()}
			onToggle={(row) =>
				apply({
					body: { inventoryId: row.id },
					item: row,
					itemId: row.itemId,
					serial: row.serial,
				})
			}
			open={Boolean(target)}
			picked={wornTiles(options.data?.items, target?.slot.item)}
			remember="loadout-item"
			single
			title="Select item to equip"
		/>
	);
}
