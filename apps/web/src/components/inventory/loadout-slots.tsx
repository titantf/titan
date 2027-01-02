"use client";

import { BACKBLING_SLOT_ID } from "@hype/contracts/backblings";
import { TITLE_SLOT_ID } from "@hype/contracts/player-titles";
import {
	WEAPON_CLASSES,
	type WeaponClassId,
} from "@hype/contracts/weapon-loadout";
import { Button } from "@hype/ui/components/button";
import { ListReset } from "@hype/ui/components/list-reset";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { LIST_MEMORY_ATTRIBUTE } from "@hype/ui/lib/list-memory";
import { ShuffleIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Fragment, useDeferredValue, useState } from "react";

import { ListBar, ListLine, NoMatch } from "@/components/items/picker/list-bar";
import { NameLoadout } from "@/components/name-tags/name-loadout";
import { NAME_TAG_SLOT } from "@/components/name-tags/types";

import { inGameUse } from "./equip-words";
import type { ShownSlot } from "./loadout-changes";
import {
	isFiltering,
	LOADOUT_LIST,
	matchingSlots,
	SLOT_STATE_LABELS,
	SLOT_STATES,
	slotState,
} from "./loadout-filter";
import { EmptyPoolNote, SlotTile } from "./loadout-slot-tile";
import { openSlots } from "./shuffle-slots";

/* The TF2 items (the first card) bring the 3D player and the item data: a
 * chunk of their own, with no loading state on purpose. A loading state puts a
 * Suspense boundary around them: React sends such a piece after the page,
 * hidden, and the class picture, the largest thing here, then waited for
 * scripts (#3116). */
const WeaponLoadout = dynamic(() =>
	import("./weapon-loadout").then((m) => m.WeaponLoadout)
);

/* Only for a player who wears a title: the style picker is a chunk of its own. */
const TitleStyleButton = dynamic(
	() =>
		import("@/components/styles/copy-styles").then((m) => m.TitleStyleButton),
	{ ssr: false }
);

/** The groups whose picker says how a slot is used in game (its keys). */
const TIP_GROUPS = new Set(["Chat Bubbles", "Voice Lines"]);

const CLASS_VALUES = WEAPON_CLASSES.map((c) => ({ value: c.id }));
const className = (id: string): string =>
	WEAPON_CLASSES.find((c) => c.id === id)?.name ?? id;

function byGroup(slots: readonly ShownSlot[]) {
	const groups = new Map<string, ShownSlot[]>();
	for (const slot of slots) {
		groups.set(slot.group, [...(groups.get(slot.group) ?? []), slot]);
	}
	return groups;
}

/**
 * The slots of one preset in their groups, under the shared search and
 * filter bar (#1771). The TF2 items come first; the group of the name tags is
 * drawn as the name card (its slots, the name and a live preview) until a
 * filter is on, which leaves only the tiles that pass. With `picks` the slots
 * are those of one class (#2024), and the TF2 items show that class.
 */
export function LoadoutSlots({
	activePreset,
	layer,
	locks,
	onPick,
	onPicks,
	onShuffle,
	picks,
	preset,
	slots,
}: {
	activePreset: number;
	/** The preset, or the layer of the class in `picks`. */
	layer: number;
	/** Slots a shuffle leaves alone. */
	locks: readonly number[];
	/** `tip`: how the slot is used in game, for its picker. */
	onPick: (slot: ShownSlot, tip?: string) => void;
	onPicks: (cls: WeaponClassId) => void;
	/** Shuffles these slots; undefined while a shuffle runs. */
	onShuffle: ((slots: number[]) => void) | undefined;
	/** The class whose picks show, "" for those of every class. */
	picks: WeaponClassId | "";
	preset: number;
	slots: ShownSlot[];
}) {
	const memory = useListMemory(LOADOUT_LIST, useSearchParams());
	const [search, setSearch] = useState("");
	const { show } = memory.values;
	const cls = picks || memory.values.class;
	const showClass = (id: WeaponClassId | "") => {
		memory.set({ class: id });
		if (picks && id) {
			onPicks(id);
		}
	};
	const filter = { search: useDeferredValue(search), show };
	const filtering = isFiltering(filter);
	const shown = matchingSlots(slots, filter);
	const back = slots.find((s) => s.slot === BACKBLING_SLOT_ID);
	// The Backbling has its card next to the cosmetics (#7004).
	const groups = byGroup(
		filtering ? shown : shown.filter((slot) => slot !== back)
	);
	const clear = () => {
		setSearch("");
		memory.set({ show: "" });
	};

	const nameGroup = slots.find((s) => s.slot === NAME_TAG_SLOT.front)?.group;
	const nameSlots = nameGroup && !filtering ? groups.get(nameGroup) : undefined;
	if (nameSlots && nameGroup) {
		groups.delete(nameGroup);
	}

	const tile = (slot: ShownSlot) => (
		<Fragment key={slot.slot}>
			<SlotTile
				locked={locks.includes(slot.slot)}
				onClick={() =>
					onPick(
						slot,
						TIP_GROUPS.has(slot.group)
							? inGameUse(slots, slot.slot)?.text
							: undefined
					)
				}
				slot={slot}
			/>
			{slot.slot === TITLE_SLOT_ID && slot.item ? (
				<TitleStyleButton slot={slot} />
			) : null}
		</Fragment>
	);

	return (
		<div className="space-y-4" {...memory.pending}>
			<div className="space-y-2">
				<ListBar
					filters={[
						{
							anyLabel: "All slots",
							display: (state) => SLOT_STATE_LABELS[state] ?? state,
							facets: SLOT_STATES.map((value) => ({
								count: slots.filter((s) => slotState(s) === value).length,
								value,
							})),
							label: "Slots",
							onChange: (value) =>
								memory.set({
									show: SLOT_STATES.find((state) => state === value) ?? "",
								}),
							value: show,
						},
						{
							anyLabel: "All classes",
							display: className,
							facets: CLASS_VALUES,
							label: "Class",
							onChange: (id) =>
								showClass(WEAPON_CLASSES.find((c) => c.id === id)?.id ?? ""),
							value: cls,
						},
					]}
					onClear={() => memory.set({ class: "", show: "" })}
					search={{
						label: "Search slots",
						onChange: setSearch,
						placeholder: "Slot or item name",
						value: search,
					}}
					shown={shown.length}
				/>
				<ListLine
					action={
						<ListReset
							changed={memory.changed || search !== ""}
							onReset={() => {
								setSearch("");
								memory.reset();
							}}
						/>
					}
					status={
						filtering
							? `${shown.length} of ${slots.length} slots`
							: `${slots.length} slots`
					}
				/>
			</div>
			<div className="grid gap-4 md:grid-cols-2">
				<WeaponLoadout
					activePreset={activePreset}
					arriving={memory.pending[LIST_MEMORY_ATTRIBUTE] !== undefined}
					backbling={
						back
							? {
									card: !filtering,
									layer,
									locked: locks.includes(back.slot),
									onPick: () => onPick(back),
									slot: back,
								}
							: null
					}
					classRow={picks === ""}
					cls={cls}
					filter={filter}
					none={
						shown.length === 0 ? (
							<NoMatch onClear={clear} title="No slot matches" />
						) : null
					}
					onCls={showClass}
					preset={preset}
				/>
				{nameSlots ? (
					<NameLoadout
						activePreset={activePreset}
						preset={layer}
						renderSlot={tile}
						slots={nameSlots}
					/>
				) : null}
				{[...groups].map(([group, inGroup]) => {
					const open = openSlots(inGroup, locks);
					return (
						<section className="rounded-lg bg-tint p-3" key={group}>
							<div className="mb-2 flex min-h-7 items-center justify-between gap-2">
								<h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
									{group}
								</h3>
								{open.length > 0 ? (
									<Button
										aria-label={`Shuffle ${group}`}
										disabled={!onShuffle}
										onClick={() => onShuffle?.(open)}
										size="icon-sm"
										title={`Shuffle ${group}`}
										variant="ghost"
									>
										<ShuffleIcon />
									</Button>
								) : null}
							</div>
							<div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] justify-items-center gap-x-1 gap-y-2 md:gap-x-2">
								{inGroup.map(tile)}
							</div>
							<EmptyPoolNote slots={inGroup} />
						</section>
					);
				})}
			</div>
		</div>
	);
}
