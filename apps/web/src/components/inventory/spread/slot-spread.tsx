"use client";

// The classes and presets that get what a titan.tf slot holds (#7004): the row
// in the slot's window, and the panel with the choice of classes in its place.
// The TF2 items have the same two (./spread-row, ./spread-panel).

import { plainText } from "@hype/contracts/colour-codes";
import { presetOfLayer } from "@hype/contracts/preset-ids";
import type { TfClass } from "@hype/tf-stage";
import {
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useState } from "react";

import { ClassTicks } from "@/components/tf2/class-picker";
import { CLASSES } from "@/components/tf2/classes";

import { presetTitle } from "../equip-words";
import { isFilled, type ShownSlot } from "../loadout-changes";
import { useLoadout, usePresetName } from "../use-loadout";
import { useCopySlot } from "../use-presets";
import { ClassRow } from "./class-row";
import { PanelBody, PanelButtons, PanelLine, PresetScope } from "./panel-parts";
import {
	ALL_CLASSES,
	alsoOn,
	changing,
	copyBody,
	holding,
	isPerClass,
	type SlotLists,
	type SlotStep,
	slotIn,
	slotSteps,
} from "./slot-classes";
import { countWords, stepLines } from "./spread-item";

/** What the panel starts with. */
export interface SpreadStart {
	every: boolean;
	ticked: readonly TfClass[];
}

interface SpreadSlot {
	/** The preset, or the layer of one class of it. */
	layer: number;
	slot: number;
}

const pickName = (pick: ShownSlot): string =>
	pick.item ? plainText(pick.item.name) : "Random item";

const countOf = (steps: readonly SlotStep[]): string =>
	steps.length > 0
		? countWords(
				new Set(steps.map(({ cls }) => cls)).size,
				new Set(steps.map(({ preset }) => preset)).size
			)
		: "";

/** The loadout and what the slot holds now; null while it holds nothing. */
function useSpreadSlot({ layer, slot }: SpreadSlot) {
	const { data } = useLoadout();
	const pick = data && slotIn(data, layer, slot);
	return data && pick && isFilled(pick) ? { data, pick } : null;
}

export function SlotSpreadRow({
	onChoose,
	...at
}: SpreadSlot & { onChoose: (start: SpreadStart) => void }) {
	const now = useSpreadSlot(at);
	return now ? <PickRow {...at} {...now} onChoose={onChoose} /> : null;
}

function PickRow({
	data,
	layer,
	onChoose,
	pick,
}: {
	data: SlotLists;
	layer: number;
	onChoose: (start: SpreadStart) => void;
	pick: ShownSlot;
}) {
	const copy = useCopySlot();
	const preset = presetOfLayer(layer);
	const one = !isPerClass(data, preset);
	const steps = slotSteps(data, pick, [preset]);
	const todo = changing(steps);
	const looks = steps.filter(({ state }) => state === "look");
	const give = (to: readonly SlotStep[]) => {
		if (!copy.isPending) {
			copy.mutate({
				...copyBody(
					layer,
					pick,
					to.map(({ cls }) => cls),
					[preset]
				),
				done: `${pickName(pick)}: saved on ${countOf(to)}`,
			});
		}
	};
	const all = { every: one, ticked: ALL_CLASSES };

	if (one) {
		return (
			<ClassRow
				busy={false}
				choose="Use in other presets"
				done="On every class: this preset has one set for all classes"
				looks={0}
				onAll={() => onChoose(all)}
				onChoose={data.presets.length > 1 ? () => onChoose(all) : undefined}
				onUpdate={() => onChoose(all)}
				wearers={[]}
			/>
		);
	}
	return (
		<ClassRow
			busy={copy.isPending}
			done={todo.length === 0 ? "On every class" : undefined}
			looks={looks.length}
			onAll={() =>
				// What another class has there is asked about, as for a TF2 item.
				todo.some(({ state }) => state === "replaces")
					? onChoose(all)
					: give(steps)
			}
			onChoose={() => onChoose({ every: false, ticked: [] })}
			onUpdate={() => give(looks)}
			wearers={alsoOn(data, layer, pick)}
		/>
	);
}

export function SlotSpreadPanel({
	onBack,
	start,
	...at
}: SpreadSlot & {
	/** Back to the item list, also once it is saved. */
	onBack: () => void;
	start: SpreadStart;
}) {
	const now = useSpreadSlot(at);
	return now ? (
		<PickPanel {...at} {...now} onBack={onBack} start={start} />
	) : null;
}

function PickPanel({
	data,
	layer,
	onBack,
	pick,
	start,
}: {
	data: SlotLists;
	layer: number;
	onBack: () => void;
	pick: ShownSlot;
	start: SpreadStart;
}) {
	const [every, setEvery] = useState(start.every);
	const [chosen, setChosen] = useState(start.ticked);
	const copy = useCopySlot();
	const nameOf = usePresetName();
	const preset = presetOfLayer(layer);
	const presets = every ? data.presets.map(({ id }) => id) : [preset];
	const byClass = presets.some((id) => isPerClass(data, id));
	const ticked = byClass ? chosen : ALL_CLASSES;
	const steps = slotSteps(data, pick, presets, ticked);
	const todo = changing(steps);
	const worn = holding(slotSteps(data, pick, presets));
	const name = pickName(pick);
	const skipped =
		byClass &&
		ticked.length > 0 &&
		ticked.length < ALL_CLASSES.length &&
		presets.some((id) => !isPerClass(data, id));

	const send = (
		classes: readonly TfClass[],
		to: readonly SlotStep[],
		what: string
	) => {
		copy.mutate({
			...copyBody(
				layer,
				pick,
				classes,
				to.map((step) => step.preset)
			),
			done: `${name}: ${what} ${countOf(to)}`,
		});
		onBack();
	};

	return (
		<>
			<DialogHeader className="gap-2 bg-popover pb-1">
				<DialogTitle>
					{name} {byClass ? "on more classes" : "in more presets"}
				</DialogTitle>
				<DialogDescription>
					It goes in {pick.label}. Nothing else changes.
				</DialogDescription>
			</DialogHeader>
			<PanelBody>
				<PresetScope
					every={every}
					onChange={setEvery}
					title={presetTitle(nameOf(preset))}
				/>
				{byClass ? (
					<ClassTicks can={ALL_CLASSES} onChange={setChosen} ticked={ticked} />
				) : null}
				{skipped ? (
					<p className="text-pretty text-muted-foreground text-sm">
						Presets with one set for all classes change only when every class is
						chosen.
					</p>
				) : null}
				<ul className="grid gap-x-4 gap-y-2 lg:grid-cols-2">
					{byClass
						? CLASSES.filter(({ id }) => ticked.includes(id)).map(
								({ id, name: title }) => (
									<PanelLine
										cls={id}
										key={id}
										lines={stepLines(
											steps.filter(({ cls }) => cls === id),
											nameOf
										)}
										title={title}
									/>
								)
							)
						: presets.map((id) => (
								<PanelLine
									key={id}
									lines={stepLines(steps.filter((step) => step.preset === id))}
									title={presetTitle(nameOf(id))}
								/>
							))}
				</ul>
			</PanelBody>
			<PanelButtons
				off={countOf(worn)}
				onBack={onBack}
				onOff={() => send([], worn, "taken off")}
				onUse={() => send(ticked, todo, "saved on")}
				use={countOf(todo)}
			/>
		</>
	);
}
