"use client";

// What the player wears in a loadout preset, per class (#1349, #1726): weapons,
// hats and eight taunts (#2014), any TF2 item for free and the Titan taunts
// they own. A weapon kept in MvM goes first in game. An empty weapon or hat
// slot is the player's own Steam item. The player stands in 3D between their
// weapons and their cosmetics (#7054), with the chosen weapon (#1642) and their
// Backbling (#332).

import { plainText } from "@hype/contracts/colour-codes";
import type { PresetLoadouts } from "@hype/contracts/tf2-creations/index";
import { wearsAnything } from "@hype/contracts/tf2-creations/random";
import type { EquippedPosition } from "@hype/contracts/tf2-steam";
import {
	WEAPON_CLASSES,
	type WeaponClass,
	type WeaponClassId,
	type WeaponLoadout as WeaponLoadoutData,
} from "@hype/contracts/weapon-loadout";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { QueryError } from "@/components/site/query-state";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { ClassPicker } from "@/components/tf2/class-picker";
import {
	hasTaunt,
	isWeaponSlot,
	moveTaunt,
	type SlotId,
	slotAt,
	slotsFor,
} from "@/components/tf2/loadout-kit";
import {
	slotSides,
	TauntSlots,
	WAITING_SIDES,
} from "@/components/tf2/loadout-slots";
import type { StageSides } from "@/components/tf2/loadout-stage";
import { usePresetLoadouts } from "@/components/tf2/loadouts/use-preset-loadouts";
import { useWeaponCounts } from "@/components/tf2/loadouts/use-weapon-counts";
import {
	randomTaunt,
	randomViews,
	settledSlot,
	shownKit,
} from "@/components/tf2/random-slots";
import { isTauntSlot } from "@/components/tf2/taunt-slots";
import { useKitCatalog } from "@/components/tf2/use-kit-catalog";
import { useLoadoutTeam } from "@/components/tf2/use-loadout-team";
import { useOwnedTaunts } from "@/components/tf2/use-owned-taunts";
import { TeamToggle } from "@/components/tf2-scene/screen/team-toggle";
import { backblingWorn } from "@/lib/backbling-worn";

import { BackblingCard, type BackSlot } from "./backbling-card";
import {
	handsOf,
	keptModelsOf,
	searchableSlots,
	standInsOf,
} from "./class-slots";
import { classWears, filledClasses, keptIn } from "./class-wear";
import { wornWhen } from "./equip-words";
import {
	isFiltering,
	matchingClassSlot,
	type SlotFilter,
} from "./loadout-filter";
import { slotItem } from "./loadout-slot-tile";
import { useOwnTf2Weapons } from "./own-tf2-weapons";
import { PlayingClass } from "./playing-class";
import { LoadoutBar } from "./saved-loadouts/loadout-bar";
import { othersIn } from "./spread/spread-item";
import { useClassKit } from "./use-class-kit";
import { usePresetName } from "./use-loadout";
import { useWeaponLoadout } from "./use-weapon-loadout";
import { WeaponMerc } from "./weapon-merc";

/* The picker brings TF2's whole item list: a chunk of its own, loaded when a
 * slot is first pressed. */
const Tf2SlotPicker = dynamic(
	() => import("./tf2-slot-picker").then((m) => m.Tf2SlotPicker),
	{ ssr: false }
);

/* Randomize, Film it, Fetch my loadout and the shared preset come after the
 * slots: chunks of their own. Until then their place is kept. */
const LoadoutTools = dynamic(
	() => import("./saved-loadouts/loadout-tools").then((m) => m.LoadoutTools),
	{ loading: () => <div className="h-[4.5rem] sm:h-8" />, ssr: false }
);
const SharePreset = dynamic(
	() => import("./saved-loadouts/share-preset").then((m) => m.SharePreset),
	{ ssr: false }
);

/** A slot pressed on this page, for the class it was pressed on. */
interface Pressed {
	cls: WeaponClassId;
	slot: SlotId;
}

/** The slot pressed on this class, if one was. */
const pressedOn = (cls: WeaponClassId, pressed: Pressed | null) =>
	pressed?.cls === cls ? pressed.slot : null;

/** Whether the slots show items of the class's list, once the class that
 * stays is known. */
const needsList = (shown: {
	arriving: boolean;
	kit: object;
	random: object;
}): boolean =>
	!shown.arriving &&
	[shown.kit, shown.random].some((slots) => Object.keys(slots).length > 0);

/** The Backbling as the merc wears it. */
function onBack(backbling: BackSlot | null, cls: WeaponClassId) {
	const item = backbling && slotItem(backbling.slot);
	return {
		back: backblingWorn(item?.function, cls, item?.paint?.spec),
		backName: item ? plainText(item.name) : undefined,
	};
}

/** What the preset's items are needed for, once they are in; what went wrong
 * when they can't be. */
function WhenLoaded({
	children,
	worn,
}: {
	children: ReactNode;
	worn: ReturnType<typeof usePresetLoadouts>;
}) {
	if (worn.data) {
		return children;
	}
	return worn.error ? (
		<QueryError
			error={worn.error}
			onRetry={() => worn.refetch()}
			title="Couldn't load your items"
		/>
	) : (
		<LoadingPart label="Loading your items" loading>
			<div className="h-64 rounded-lg" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

/** No slots to show: the player stays in the middle. */
const NO_SIDES: StageSides = { cosmetics: null, weapons: null };

/** What stands on both sides of the player. */
function sidesOf(
	worn: ReturnType<typeof usePresetLoadouts>,
	tiles: Parameters<typeof slotSides>[0],
	backbling: BackSlot | null
): StageSides {
	if (!worn.data) {
		return worn.error ? NO_SIDES : WAITING_SIDES;
	}
	return slotSides({
		...tiles,
		extra: backbling?.card ? <BackblingCard {...backbling} /> : null,
	});
}

/** The player in 3D between the slots of their class, under the classes. */
function ClassItems({
	activePreset,
	arriving,
	at,
	backbling,
	classRow,
	data,
	onCls,
	preset,
}: {
	activePreset: number;
	arriving: boolean;
	/** The class to show, and the slot the filter found. */
	at: { cls: WeaponClass; slot: SlotId | null };
	backbling: BackSlot | null;
	classRow: boolean;
	data: WeaponLoadoutData;
	onCls: (cls: WeaponClassId) => void;
	preset: number;
}) {
	const { cls } = at;
	const [inHand, setInHand] = useState<Pressed | null>(null);
	// The slot stays while the picker closes, so its text does not change.
	const [opened, setOpened] = useState<Pressed | null>(null);
	const [open, setOpen] = useState(false);
	const own = useOwnTf2Weapons();
	const classKit = useClassKit(cls, preset, data);
	const { kit, put, random, save, setRandom, worn } = classKit;
	const [team, setTeam] = useLoadoutTeam();

	const slot = pressedOn(cls.id, opened) ?? "primary";
	const pickerMounted = useOpenedOnce(open);
	const { catalog, state, taunts } = useKitCatalog(
		cls.id,
		open || needsList({ arriving, kit, random }),
		hasTaunt(kit) || randomTaunt(random) || (open && isTauntSlot(slot))
	);
	const row = worn.data?.loadouts.find((one) => one.class === cls.id);
	const views = randomViews({
		catalog,
		dressed: { kit, random },
		now: row?.now,
		owned: useOwnedTaunts(randomTaunt(random)),
	});
	const shown = shownKit(kit, views);
	const counts = useWeaponCounts(shown);

	const slots = slotsFor(cls.id, kit, true);
	const inUse = (of: EquippedPosition | SlotId) =>
		keptIn(data, cls, preset, of).inUse;
	const found = at.slot && isWeaponSlot(at.slot) ? at.slot : null;
	const held = slotAt(
		slots,
		pressedOn(cls.id, inHand) ?? found ?? classKit.held
	);
	const items = own.data?.[cls.id] ?? [];
	const here = keptIn(data, cls, preset, slot);
	const note = wornWhen(
		worn.data?.enabled ?? true,
		preset === activePreset,
		usePresetName()(preset)
	);

	const show = (of: SlotId) => {
		if (isWeaponSlot(of)) {
			setInHand({ cls: cls.id, slot: of });
		}
		setOpened({ cls: cls.id, slot: settledSlot({ kit, random }, of) });
		setOpen(true);
	};

	const tiles = {
		alsoOn: othersIn(classWears(data, worn.data, preset), cls.id),
		at: open ? slot : at.slot,
		catalog,
		counts,
		held,
		kit: shown,
		onOpen: show,
		random: views,
		slots,
		standIns: standInsOf({ catalog, inUse, items, kit: shown, views }),
		team,
	};
	return (
		<div className="space-y-3">
			{classRow ? (
				<ClassPicker
					at={cls.id}
					filled={filledClasses(data, worn.data, preset)}
					onPick={onCls}
				/>
			) : null}
			<div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<div className="min-w-0 space-y-2 lg:[@media(min-height:52rem)]:sticky lg:top-20 lg:self-start">
					<WeaponMerc
						{...onBack(backbling, cls.id)}
						body={inUse(held)?.body}
						className="min-h-[26rem] sm:min-h-[32rem]"
						cls={cls}
						holding={handsOf({
							catalog,
							copy: inUse(held),
							counts,
							own: items.find((item) => item.position === held),
							pick: shown[held],
							slot: held,
						})}
						items={own.isPending || worn.isPending ? undefined : items}
						kept={keptModelsOf(cls.id, inUse)}
						kit={shown}
						slot={keptIn(data, cls, preset, held).place ?? 0}
						slots={sidesOf(worn, tiles, backbling)}
						team={team}
					/>
					<TeamToggle
						className="justify-center"
						onChange={setTeam}
						team={team}
					/>
				</div>
				<div className="min-w-0 space-y-3">
					<PlayingClass at={cls.id} onPick={onCls} />
					<WhenLoaded worn={worn}>
						<LoadoutBar cls={cls} kept={data} preset={preset} worn={row} />
						<TauntSlots {...tiles} />
						<LoadoutTools
							cls={cls}
							key={`${preset}-${cls.id}`}
							loadout={{
								cls: cls.id,
								effect: "",
								held: classKit.held,
								kit,
								name: row?.saved?.name ?? "",
								random,
								team,
							}}
							preset={preset}
						/>
						<p className="text-pretty text-muted-foreground text-sm">{note}</p>
					</WhenLoaded>
					{pickerMounted ? (
						<Tf2SlotPicker
							catalog={catalog}
							cls={cls}
							counts={counts}
							keptCount={here.copies.length}
							keptInUse={here.inUse}
							kit={kit}
							listState={
								isTauntSlot(slot) && state === "ready" ? taunts : state
							}
							note={note}
							onClose={() => setOpen(false)}
							onMove={(list, from, to) => {
								save(list, {
									kit: moveTaunt(kit, from, to),
									random: moveTaunt(random, from, to),
								});
								setOpened({ cls: cls.id, slot: to });
							}}
							onPick={(list, pick) => {
								const next = put(list, slot, pick);
								setOpened({ cls: cls.id, slot: settledSlot(next, slot) });
							}}
							onRandom={(list, picks) => {
								const next = setRandom(list, slot, picks);
								setOpened({ cls: cls.id, slot: settledSlot(next, slot) });
							}}
							open={open}
							preset={preset}
							random={random}
							slot={slot}
							views={views}
						/>
					) : null}
				</div>
			</div>
		</div>
	);
}

/** Opens on a class that wears something here, else on one that has a kept
 * weapon to pick. */
const firstClass = (
	kept: WeaponLoadoutData,
	worn: PresetLoadouts | undefined
): WeaponClass =>
	WEAPON_CLASSES.find((cls) =>
		worn?.loadouts.some(
			(row) => row.class === cls.id && wearsAnything(row.payload)
		)
	) ??
	WEAPON_CLASSES.find((cls) =>
		kept.copies.some((copy) => copy.classType === cls.classType)
	) ??
	WEAPON_CLASSES[0];

/** The TF2 items of a preset, or `none` when the filter leaves no slot. */
export function WeaponLoadout({
	activePreset,
	arriving = false,
	backbling,
	classRow = true,
	cls,
	filter,
	none = null,
	onCls,
	preset,
}: {
	/** The preset used in game. */
	activePreset: number;
	/** True until the class of the last visit is known: the items of the one
	 * that shows until then, over 2 MB of them, are not loaded. */
	arriving?: boolean;
	/** The Backbling slot; null while the page has none. */
	backbling: BackSlot | null;
	/** False when the page has a row of classes for it already. */
	classRow?: boolean;
	/** The class to show, "" for one that has something. */
	cls: WeaponClassId | "";
	filter: SlotFilter;
	none?: ReactNode;
	onCls: (cls: WeaponClassId) => void;
	preset: number;
}) {
	const { data, error, isPending, refetch } = useWeaponLoadout();
	const worn = usePresetLoadouts(preset);
	const own = useOwnTf2Weapons();
	// Without a class of the player's choice, the preset says which one.
	const waits = isPending || (cls === "" && worn.isPending);

	let at: { cls: WeaponClass; slot: SlotId | null } | null = null;
	if (data && !waits) {
		at = isFiltering(filter)
			? matchingClassSlot(
					searchableSlots(data, worn.data, own.data, preset),
					filter,
					cls
				)
			: {
					cls:
						WEAPON_CLASSES.find(({ id }) => id === cls) ??
						firstClass(data, worn.data),
					slot: null,
				};
		if (!at) {
			return none ? <div className="md:col-span-2">{none}</div> : null;
		}
	}
	return (
		<section
			aria-labelledby="loadout-weapons"
			className="space-y-3 rounded-lg bg-tint p-3 md:col-span-2"
		>
			<div className="flex min-h-8 items-center justify-between gap-2">
				<h3
					className="font-medium text-muted-foreground text-xs uppercase tracking-wide"
					id="loadout-weapons"
				>
					Weapons, hats and taunts
				</h3>
				{data ? <SharePreset kept={data} key={preset} preset={preset} /> : null}
			</div>
			{waits ? (
				<LoadingPart label="Loading your items" loading>
					<div
						className="h-[60rem] rounded-lg lg:h-[44rem]"
						{...SKULLET_BLOCK}
					/>
				</LoadingPart>
			) : null}
			{error && !data ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load your weapons"
				/>
			) : null}
			{data && at ? (
				<ClassItems
					activePreset={activePreset}
					arriving={arriving}
					at={at}
					backbling={backbling}
					classRow={classRow}
					data={data}
					onCls={onCls}
					preset={preset}
				/>
			) : null}
		</section>
	);
}
