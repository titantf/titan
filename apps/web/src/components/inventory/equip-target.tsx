"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { itemFrame } from "@/components/items/item-image";
import { PRESETS } from "./constants";
import { BOTH_RAGDOLL_SLOTS, isRagdoll, loadoutName } from "./equip-words";
import { SlotBody, slotText } from "./loadout-slot-tile";
import type { LoadoutSlotDef, LoadoutSlotView } from "./types";

const LEGEND = "mb-1.5 font-medium text-sm";
/** "Emote 3" is drawn as its number: the key pressed in game. */
const NUMBERED = /\s(\d+)$/;

/** Loadout A to H, one tap each; the dot marks the one in use. */
export function LoadoutChoice({
	active,
	onPick,
	preset,
}: {
	active: number;
	onPick: (preset: number) => void;
	preset: number;
}) {
	return (
		<fieldset className="min-w-0 shrink-0">
			<legend className={LEGEND}>Loadout</legend>
			<div className="grid grid-cols-8 gap-1.5">
				{PRESETS.map((letter, i) => (
					<Button
						aria-label={
							i === active ? `${loadoutName(i)}, in use` : loadoutName(i)
						}
						aria-pressed={i === preset}
						className="relative h-10 px-0 sm:h-9"
						key={letter}
						onClick={() => onPick(i)}
						variant={i === preset ? "default" : "outline"}
					>
						{letter}
						{i === active ? (
							<span
								aria-hidden="true"
								className="absolute top-1 right-1 size-1.5 rounded-full bg-success"
							/>
						) : null}
					</Button>
				))}
			</div>
			<p className="mt-1.5 text-muted-foreground text-xs">
				You use {loadoutName(active)} now.
			</p>
		</fieldset>
	);
}

function SlotButton({
	def,
	onPick,
	picked,
	view,
}: {
	def: LoadoutSlotDef;
	onPick: () => void;
	picked: boolean;
	/** What is in the slot now; undefined while that is not known. */
	view: LoadoutSlotView | undefined;
}) {
	const number = NUMBERED.exec(def.label)?.[1];
	const shown = view?.random ? view.rolled : view?.item;
	const text = view ? slotText(view) : def.label;
	return (
		<button
			aria-label={text}
			aria-pressed={picked}
			className="grid min-w-0 content-start gap-1 rounded-[13px] text-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
			onClick={onPick}
			title={text}
			type="button"
		>
			<span
				className={cn(
					"relative flex aspect-square items-center justify-center p-1.5",
					shown
						? "item-frame overflow-hidden"
						: "rounded-[13px] border-2 border-border border-dashed",
					picked && "outline-2 outline-primary"
				)}
				{...(shown ? itemFrame(shown.quality) : {})}
			>
				{view ? <SlotBody preview={false} slot={view} /> : null}
				{number ? (
					<span className="absolute top-0.5 left-1.5 font-semibold text-xs tabular-nums">
						{number}
					</span>
				) : null}
			</span>
			{number ? null : (
				<span className="text-[11px] text-muted-foreground leading-tight">
					{def.label}
				</span>
			)}
		</button>
	);
}

/**
 * The slots an item fits, each with what is in it now. An item with one slot
 * has nothing to pick: it only says what it replaces.
 */
export function SlotChoice({
	onPick,
	picked,
	slots,
	views,
}: {
	onPick: (slots: number[]) => void;
	picked: number[];
	slots: LoadoutSlotDef[];
	views: LoadoutSlotView[] | undefined;
}) {
	const viewOf = (slot: number) => views?.find((v) => v.slot === slot);
	const now = picked.flatMap((slot) => viewOf(slot) ?? []);
	const groups = [...new Set(slots.map((s) => s.group))].map((name) => ({
		defs: slots.filter((s) => s.group === name),
		name,
	}));
	const both = picked.length > 1;
	return (
		<>
			{slots.length > 1
				? groups.map(({ defs, name }) => (
						<fieldset className="min-w-0 shrink-0" key={name}>
							<legend className={LEGEND}>
								{groups.length > 1 ? name : "Slot"}
							</legend>
							<div
								className={cn(
									"grid grid-cols-4 gap-2",
									defs.length > 4 && "sm:grid-cols-8"
								)}
							>
								{defs.map((def) => (
									<SlotButton
										def={def}
										key={def.slot}
										onPick={() => onPick([def.slot])}
										picked={picked.includes(def.slot)}
										view={viewOf(def.slot)}
									/>
								))}
							</div>
							{isRagdoll(defs) ? (
								<Button
									aria-pressed={both}
									className="mt-2"
									onClick={() => onPick(BOTH_RAGDOLL_SLOTS)}
									size="sm"
									variant={both ? "default" : "outline"}
								>
									Use both slots
								</Button>
							) : null}
						</fieldset>
					))
				: null}
			{now.length > 0 ? (
				<p className="shrink-0 text-muted-foreground text-sm" role="status">
					Now in {now.map(slotText).join(" · ")}
				</p>
			) : null}
		</>
	);
}
