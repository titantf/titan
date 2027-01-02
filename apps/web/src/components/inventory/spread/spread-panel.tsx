"use client";

// The classes that get an item (#1912): a tick on each portrait, what happens
// to it there, and what makes room where three cosmetics are worn. It takes
// the place of the item list in the slot's window.

import {
	type ClassCatalog,
	DEFAULT_ASSET_BASE,
	iconUrl,
	type TfClass,
} from "@hype/tf-stage";
import { useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { Choice } from "@/components/tf2/choice";
import { ClassTicks } from "@/components/tf2/class-picker";
import { CLASSES } from "@/components/tf2/classes";
import { kitEntry } from "@/components/tf2/gold-items";
import {
	COSMETIC_SLOTS,
	type KitItem,
	type SlotId,
} from "@/components/tf2/loadout-kit";
import { presetTitle } from "../equip-words";
import { useLoadout, usePresetName } from "../use-loadout";
import { PanelBody, PanelButtons, PanelLine, PresetScope } from "./panel-parts";
import {
	cantText,
	countText,
	fitsOf,
	offSwaps,
	type Replace,
	type Step,
	type Swap,
	stepLines,
	stepsFor,
	swapsOf,
} from "./spread-item";
import { saveOf, useClassLists, useSpreadSave, useWears } from "./use-spread";

export function SpreadPanel({
	item,
	name,
	onBack,
	preset,
	slot,
	start,
}: {
	item: KitItem;
	name: string;
	/** Back to the item list, also once it is saved. */
	onBack: () => void;
	preset: number;
	slot: SlotId;
	/** The classes ticked at first. */
	start: readonly TfClass[];
}) {
	const [every, setEvery] = useState(false);
	const [ticked, setTicked] = useState(start);
	const [replace, setReplace] = useState<Replace>({});
	const { lists, ...loading } = useClassLists(slot, true);
	const nameOf = usePresetName();
	const all = useLoadout().data?.presets.map(({ id }) => id) ?? [preset];
	const { wears, ...reading } = useWears(every ? all : [preset]);
	const save = useSpreadSave(all);

	const fits = lists && fitsOf(lists, item, slot);
	const steps =
		fits && wears
			? stepsFor({
					catalogs: lists,
					fits,
					replace,
					wears: wears.filter(({ cls }) => ticked.includes(cls)),
				})
			: undefined;
	const swaps = swapsOf(steps ?? []);
	const off = offSwaps(wears ?? [], item);
	const send = (changes: readonly Swap[], what: string, about?: string) => {
		save.mutate(saveOf(changes, what, about));
		onBack();
	};
	const failed = [loading, reading].find(({ error }) => error);
	const cant = fits && cantText(fits, item);

	return (
		<>
			<PanelBody>
				<PresetScope
					every={every}
					onChange={setEvery}
					title={presetTitle(nameOf(preset))}
				/>
				{failed ? (
					<QueryError
						error={failed.error}
						onRetry={() => failed.refetch()}
						title="Couldn't load the classes"
					/>
				) : null}
				{fits || failed ? null : (
					<LoadingPart label="Loading the classes" loading>
						<div className="h-40 rounded-lg" {...SKULLET_BLOCK} />
					</LoadingPart>
				)}
				{fits ? (
					<div className="space-y-2">
						<ClassTicks
							can={CLASSES.flatMap(({ id }) => (fits[id] ? [id] : []))}
							onChange={setTicked}
							ticked={ticked}
						/>
						{cant ? (
							<p className="text-pretty text-muted-foreground text-sm">
								{cant}
							</p>
						) : null}
					</div>
				) : null}
				{lists && steps ? (
					<ul className="grid gap-x-4 gap-y-2 lg:grid-cols-2">
						{CLASSES.map(({ id, name: title }) => (
							<ClassLine
								catalog={lists[id]}
								every={every}
								key={id}
								nameOf={nameOf}
								onReplace={(of) => setReplace({ ...replace, [id]: of })}
								steps={steps.filter(({ cls }) => cls === id)}
								title={title}
								wanted={replace[id]}
							/>
						))}
					</ul>
				) : null}
			</PanelBody>
			<PanelButtons
				off={off.length > 0 ? countText(off) : ""}
				onBack={onBack}
				onOff={() => send(off, `${name}: taken off`)}
				onUse={() => send(swaps, `${name}: saved on`, cant)}
				use={swaps.length > 0 ? countText(swaps) : ""}
			/>
		</>
	);
}

/** A ticked class and what happens to it; nothing for the others. */
function ClassLine({
	catalog,
	every,
	nameOf,
	onReplace,
	steps,
	title,
	wanted,
}: {
	catalog: ClassCatalog;
	/** Its steps are those of all presets. */
	every: boolean;
	nameOf: (preset: number) => string;
	onReplace: (slot: SlotId) => void;
	/** What happens in each preset. */
	steps: readonly Step[];
	title: string;
	/** The cosmetic slot the player chose. */
	wanted: SlotId | undefined;
}) {
	const [step] = steps;
	if (!step) {
		return null;
	}
	return (
		<PanelLine cls={step.cls} lines={stepLines(steps, nameOf)} title={title}>
			{steps.some(({ full }) => full) ? (
				<fieldset
					aria-label={`What ${title} takes off`}
					className="flex shrink-0 gap-1"
				>
					{COSMETIC_SLOTS.map((id, index) => (
						<RoomChoice
							catalog={catalog}
							key={id}
							number={index + 1}
							on={id === (every ? wanted : step.slot)}
							onPick={() => onReplace(id)}
							worn={every ? undefined : step.kit[id]}
						/>
					))}
				</fieldset>
			) : null}
		</PanelLine>
	);
}

/** One of the three cosmetics that can make room: its picture in one preset,
 * the number of its slot for all of them. */
function RoomChoice({
	catalog,
	number,
	on,
	onPick,
	worn,
}: {
	catalog: ClassCatalog;
	number: number;
	on: boolean;
	onPick: () => void;
	worn: KitItem | undefined;
}) {
	const entry = worn && kitEntry(catalog, worn);
	const label = `Replace ${entry?.n ?? `Cosmetic ${number}`}`;
	return (
		<Choice
			aria-label={label}
			className="size-10 overflow-hidden p-0.5 text-sm"
			on={on}
			onClick={onPick}
			title={label}
		>
			{entry?.i ? (
				// biome-ignore lint/performance/noImgElement: TF2's own icon at a fixed size, as the item tiles draw it.
				<img
					alt=""
					className="size-full object-contain"
					height={36}
					src={iconUrl(DEFAULT_ASSET_BASE, entry.i)}
					width={36}
				/>
			) : (
				number
			)}
		</Choice>
	);
}
