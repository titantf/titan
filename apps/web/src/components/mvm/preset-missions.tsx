"use client";

// Valve's missions to start from (#1436), as cards by map with a search and
// filters. A pick fetches the game's file and hands over a copy to change.

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { SearchPill } from "@/components/chat/search-pill";
import type { Mission } from "@/lib/mvm/mission";
import {
	ALL_PRESETS,
	DIFFICULTIES,
	DIFFICULTY_NAMES,
	type Difficulty,
	MAP_NAMES,
	type PresetMission,
	type PresetQuery,
	presetFaces,
	presetGroups,
	presetTitle,
	type StockMap,
} from "@/lib/mvm/presets/catalog";
import { loadPreset } from "@/lib/mvm/presets/load";
import { toast } from "@/lib/toast";

import { RobotIcon } from "./robot-face";

export const PRESET_CARD =
	"min-w-0 rounded-xl bg-tint text-left text-sm transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-60";
export const PRESET_CARDS = "grid gap-3 sm:grid-cols-2";

const MAX_FACES = 8;
const PICK = "pointer-coarse:h-11! w-full max-sm:h-11!";

const MAP_OPTIONS: readonly { label: string; value: StockMap | "all" }[] = [
	{ label: "All maps", value: "all" },
	...presetGroups(ALL_PRESETS).map(({ map }) => ({
		label: MAP_NAMES[map],
		value: map,
	})),
];
const DIFFICULTY_OPTIONS: readonly {
	label: string;
	value: Difficulty | "all";
}[] = [
	{ label: "Any difficulty", value: "all" },
	...DIFFICULTIES.map((value) => ({ label: DIFFICULTY_NAMES[value], value })),
];

export const waveCount = (waves: number): string =>
	waves === 1 ? "1 wave" : `${waves} waves`;

function PresetCard({
	disabled,
	loading,
	onPick,
	preset,
}: {
	disabled: boolean;
	loading: boolean;
	onPick: () => void;
	preset: PresetMission;
}) {
	const faces = presetFaces(preset);
	const more = faces.length - MAX_FACES;
	const level = preset.difficulty
		? DIFFICULTY_NAMES[preset.difficulty]
		: "Not in the game's menu";
	return (
		<button
			className={cn(PRESET_CARD, "flex flex-col overflow-hidden")}
			disabled={disabled}
			onClick={onPick}
			type="button"
		>
			{/* biome-ignore lint/performance/noImgElement: a small fixed picture from public/, served as it is */}
			<img
				alt=""
				className="aspect-video w-full object-cover"
				decoding="async"
				height={360}
				loading="lazy"
				src={`/servers/stock/${preset.map}.webp`}
				width={640}
			/>
			<span className="grid w-full min-w-0 gap-2 p-3">
				<span className="flex min-w-0 items-center gap-2 font-semibold">
					<span className="truncate">{presetTitle(preset)}</span>
					{loading ? <Spinner /> : null}
				</span>
				<span className="text-muted-foreground text-xs">
					{level} · {waveCount(preset.waves)}
				</span>
				<span className="flex flex-wrap gap-1">
					{(more > 0 ? faces.slice(0, MAX_FACES - 1) : faces).map((face) => (
						<RobotIcon
							face={face}
							key={`${face.look}:${face.giant}`}
							size="sm"
						/>
					))}
					{more > 0 ? (
						<span className="flex size-7 items-center justify-center rounded-md bg-tint-strong text-xs tabular-nums">
							+{more + 1}
						</span>
					) : null}
				</span>
			</span>
		</button>
	);
}

function PresetFilters({
	onChange,
	query,
}: {
	onChange: (query: PresetQuery) => void;
	query: PresetQuery;
}) {
	return (
		<div className="grid grid-cols-2 gap-2">
			<SearchPill
				className="col-span-2 max-sm:h-11"
				label="Search missions"
				onChange={(search) => onChange({ ...query, search })}
				value={query.search}
			/>
			<OptionSelect
				aria-label="Map"
				className={PICK}
				onValueChange={(map) => onChange({ ...query, map })}
				options={MAP_OPTIONS}
				value={query.map}
			/>
			<OptionSelect
				aria-label="Difficulty"
				className={PICK}
				onValueChange={(difficulty) => onChange({ ...query, difficulty })}
				options={DIFFICULTY_OPTIONS}
				value={query.difficulty}
			/>
		</div>
	);
}

export function PresetMissions({
	first,
	onOpen,
}: {
	/** Stands before the missions, whatever the search. */
	first?: ReactNode;
	onOpen: (mission: Mission) => void;
}) {
	const [query, setQuery] = useState(ALL_PRESETS);
	const load = useMutation({ mutationFn: loadPreset });
	const groups = presetGroups(query);
	// Told here and not in the mutation, so a pick that is still loading when
	// the dialog closes opens nothing.
	const pick = (preset: PresetMission) =>
		load.mutate(preset, {
			onError: () =>
				toast.error(`Couldn't load ${presetTitle(preset)}. Try again.`),
			onSuccess: onOpen,
		});
	return (
		<div className="grid gap-5" data-preset-missions="">
			<PresetFilters onChange={setQuery} query={query} />
			{first}
			{groups.map(({ map, missions }) => (
				<section className="grid gap-2" key={map}>
					<h3 className="font-semibold text-sm">{MAP_NAMES[map]}</h3>
					<div className={PRESET_CARDS}>
						{missions.map((preset) => (
							<PresetCard
								disabled={load.isPending}
								key={preset.file}
								loading={load.isPending && load.variables.file === preset.file}
								onPick={() => pick(preset)}
								preset={preset}
							/>
						))}
					</div>
				</section>
			))}
			{groups.length === 0 ? (
				<div className="grid justify-items-start gap-2">
					<p className="text-muted-foreground text-sm">No mission matches.</p>
					<Button
						onClick={() => setQuery(ALL_PRESETS)}
						size="sm"
						variant="secondary"
					>
						Clear filters
					</Button>
				</div>
			) : null}
		</div>
	);
}

/** What New opens: a blank mission, or a copy of one of Valve's. */
export function NewMissionDialog({
	onBlank,
	onOpen,
	onOpenChange,
	open,
}: {
	onBlank: () => void;
	onOpen: (mission: Mission) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>New mission</DialogTitle>
					<DialogDescription>
						Start with a blank one, or with your own copy of a Valve mission.
					</DialogDescription>
				</DialogHeader>
				<PresetMissions
					first={
						<button
							className={cn(PRESET_CARD, "flex items-center gap-3 p-3")}
							onClick={() => {
								onOpenChange(false);
								onBlank();
							}}
							type="button"
						>
							<span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint-strong">
								<PlusIcon className="size-5" />
							</span>
							<span className="grid gap-0.5">
								<span className="font-semibold">Blank mission</span>
								<span className="text-muted-foreground text-xs">
									One wave to build on
								</span>
							</span>
						</button>
					}
					onOpen={(mission) => {
						onOpenChange(false);
						onOpen(mission);
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}
