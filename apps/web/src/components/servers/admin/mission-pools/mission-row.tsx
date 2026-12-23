"use client";

import type { MissionPoolEntry } from "@hype/contracts/staff-mission-pools";
import { Checkbox } from "@hype/ui/components/checkbox";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { GripVerticalIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useId } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import type { RowDrag } from "@/hooks/use-row-drag";

import type { MissionRow } from "./mission-draft";
import { missionDetail, WEIGHT_OPTIONS, weightLabel } from "./mission-words";

const ICON_BUTTON =
	"grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:size-9";

/** What staff can do with one mission. */
export interface RowActions {
	onChange: (
		key: string,
		patch: Partial<Pick<MissionPoolEntry, "on" | "weight">>
	) => void;
	onPick: (keys: readonly string[], on: boolean) => void;
	onRemove: (key: string) => void;
}

function RowControls({
	actions,
	canDrag,
	name,
	onGrab,
	onStep,
	row,
}: {
	actions: RowActions;
	canDrag: boolean;
	name: string;
	onGrab: (event: PointerEvent<HTMLElement>) => void;
	onStep: (by: -1 | 1) => void;
	row: MissionRow;
}) {
	const { entry, key } = row;
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			onStep(event.key === "ArrowUp" ? -1 : 1);
		}
	};
	return (
		<>
			<div className="w-20">
				<OptionSelect
					aria-label={`How often ${name} comes up`}
					onValueChange={(value) =>
						actions.onChange(key, { weight: Number(value) })
					}
					options={WEIGHT_OPTIONS}
					value={String(entry.weight)}
				/>
			</div>
			<Switch
				aria-label={`${name} is on`}
				checked={entry.on}
				className="mx-2"
				onCheckedChange={(on) => actions.onChange(key, { on })}
			/>
			{canDrag ? (
				<button
					aria-label={`Move ${name}`}
					aria-roledescription="sortable"
					className={cn(
						ICON_BUTTON,
						"cursor-grab touch-none active:cursor-grabbing"
					)}
					data-sheet-nodrag=""
					onKeyDown={onKeyDown}
					onPointerDown={onGrab}
					type="button"
				>
					<GripVerticalIcon aria-hidden className="size-4" />
				</button>
			) : null}
			<button
				aria-label={`Remove ${name}`}
				className={ICON_BUTTON}
				onClick={() => actions.onRemove(key)}
				type="button"
			>
				<XIcon aria-hidden className="size-4" />
			</button>
		</>
	);
}

/** One mission of a pool: pick, facts, how often, on or off, place, remove. */
export function MissionRowItem({
	actions,
	canDrag,
	canEdit,
	drag,
	onGrab,
	onStep,
	picked,
	row,
}: {
	actions: RowActions;
	/** Off while the list is filtered: the neighbours are not all there. */
	canDrag: boolean;
	canEdit: boolean;
	drag: RowDrag | null;
	onGrab: (event: PointerEvent<HTMLElement>) => void;
	onStep: (by: -1 | 1) => void;
	picked: boolean;
	row: MissionRow;
}) {
	const id = useId();
	const { entry, key, mission } = row;
	const name = mission?.label ?? entry.mission;
	const text = (
		<>
			<span className="block break-words font-medium">{name}</span>
			<span className="block break-words text-muted-foreground text-xs tabular-nums">
				{mission ? missionDetail(mission) : "Not on the mission list"}
			</span>
			{mission ? (
				<span className="block break-all text-muted-foreground text-xs">
					{entry.mission}
				</span>
			) : null}
		</>
	);
	return (
		<li
			className={cn(
				"relative flex flex-wrap items-center gap-x-3 rounded-lg px-3 py-1.5",
				drag ? "z-10 bg-muted shadow-lg" : "hover:bg-tint"
			)}
			data-row={key}
			style={drag ? { transform: `translateY(${drag.dy}px)` } : undefined}
		>
			{canEdit ? (
				<>
					<Checkbox
						checked={picked}
						id={id}
						onCheckedChange={(on) => actions.onPick([key], on)}
					/>
					<label
						className="min-w-0 flex-1 basis-48 cursor-pointer py-1 text-sm"
						htmlFor={id}
					>
						{text}
					</label>
					<div className="ml-auto flex shrink-0 items-center">
						<RowControls
							actions={actions}
							canDrag={canDrag}
							name={name}
							onGrab={onGrab}
							onStep={onStep}
							row={row}
						/>
					</div>
				</>
			) : (
				<>
					<div className="min-w-0 flex-1 basis-48 py-1 text-sm">{text}</div>
					<span className="text-muted-foreground text-sm tabular-nums">
						{weightLabel(entry.weight)}
					</span>
					<StatusPill tone={entry.on ? "good" : "neutral"}>
						{entry.on ? "On" : "Off"}
					</StatusPill>
				</>
			)}
		</li>
	);
}
