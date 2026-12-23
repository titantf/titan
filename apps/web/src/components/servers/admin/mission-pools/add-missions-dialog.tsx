"use client";

import { filterByWords } from "@hype/contracts/search-words";
import {
	type ListedMission,
	type MissionPoolEntry,
	missionKey,
} from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useId, useMemo, useState } from "react";

import { SearchField } from "@/components/admin/kit/controls";
import { countLabel } from "@/lib/format";

import { missionsToAdd } from "./mission-draft";
import {
	ANY,
	makerOptions,
	missionDetail,
	missionText,
	passes,
	TIER_OPTIONS,
	type TierChoice,
} from "./mission-words";

/** Rows drawn at once; a search or a filter finds the rest. */
const SHOWN = 80;

function PickList({
	missions,
	onPick,
	picked,
}: {
	missions: readonly ListedMission[];
	onPick: (missions: readonly ListedMission[], on: boolean) => void;
	picked: ReadonlySet<string>;
}) {
	const id = useId();
	const isPicked = (mission: ListedMission) =>
		picked.has(missionKey(mission.name));
	return (
		<div className="space-y-2">
			<div className="flex min-h-9 items-center gap-3 px-4">
				<Checkbox
					checked={missions.length > 0 && missions.every(isPicked)}
					disabled={missions.length === 0}
					id={`${id}-all`}
					onCheckedChange={(on) => onPick(missions, on)}
				/>
				<label
					className="cursor-pointer text-sm tabular-nums"
					htmlFor={`${id}-all`}
				>
					Pick all {countLabel(missions.length, "mission")} found
				</label>
			</div>
			<ul
				aria-label="Missions to add"
				className="max-h-[min(20rem,28dvh)] overflow-y-auto overscroll-contain rounded-lg bg-tint p-1"
			>
				{missions.slice(0, SHOWN).map((mission) => (
					<li key={mission.name}>
						<label
							className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-1.5 hover:bg-tint-strong"
							htmlFor={`${id}-${mission.name}`}
						>
							<Checkbox
								checked={isPicked(mission)}
								id={`${id}-${mission.name}`}
								onCheckedChange={(on) => onPick([mission], on)}
							/>
							<span className="min-w-0 flex-1 text-sm">
								<span className="block break-words font-medium">
									{mission.label}
								</span>
								<span className="block break-all text-muted-foreground text-xs">
									{mission.map}
								</span>
								<span className="block break-words text-muted-foreground text-xs tabular-nums">
									{missionDetail(mission)}
								</span>
							</span>
						</label>
					</li>
				))}
				{missions.length > SHOWN ? (
					<li className="px-3 py-2 text-muted-foreground text-sm">
						{countLabel(missions.length - SHOWN, "more mission")}. Search to
						find them.
					</li>
				) : null}
				{missions.length === 0 ? (
					<li className="px-3 py-4 text-center text-muted-foreground text-sm">
						No mission outside this pool matches.
					</li>
				) : null}
			</ul>
		</div>
	);
}

/** Add missions of the global list to a pool: search, filter and tick. */
export function AddMissionsDialog({
	entries,
	missions,
	onAdd,
	onOpenChange,
	open,
}: {
	entries: readonly MissionPoolEntry[];
	missions: readonly ListedMission[];
	onAdd: (missions: readonly ListedMission[]) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const [search, setSearch] = useState("");
	const [tier, setTier] = useState<TierChoice>(ANY);
	const [maker, setMaker] = useState<string>(ANY);
	const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
	const all = useMemo(
		() => (open ? missionsToAdd(missions, entries) : []),
		[entries, missions, open]
	);
	const makers = useMemo(() => makerOptions(missions), [missions]);
	const found = filterByWords(all, search, missionText).filter((mission) =>
		passes(mission, { maker, tier })
	);
	const chosen = all.filter((mission) => picked.has(missionKey(mission.name)));
	const pick = (some: readonly ListedMission[], on: boolean) => {
		const next = new Set(picked);
		for (const { name } of some) {
			if (on) {
				next.add(missionKey(name));
			} else {
				next.delete(missionKey(name));
			}
		}
		setPicked(next);
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-xl">
				<form
					className="min-w-0 space-y-4"
					noValidate
					onSubmit={(e) => {
						e.preventDefault();
						if (chosen.length > 0) {
							onAdd(chosen);
							onOpenChange(false);
						}
					}}
				>
					<DialogHeader>
						<DialogTitle>Add missions</DialogTitle>
						<DialogDescription>
							They come in switched on, each as often as the others.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-2">
						<SearchField
							label="Search the mission list"
							onChange={setSearch}
							placeholder="Map, mission or maker"
							value={search}
						/>
						<div className="grid grid-cols-2 gap-2">
							<OptionSelect
								aria-label="Difficulty"
								onValueChange={setTier}
								options={TIER_OPTIONS}
								value={tier}
							/>
							<OptionSelect
								aria-label="Made by"
								onValueChange={setMaker}
								options={makers}
								value={maker}
							/>
						</div>
						<PickList missions={found} onPick={pick} picked={picked} />
					</div>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={chosen.length === 0} type="submit">
							{chosen.length > 0
								? `Add ${countLabel(chosen.length, "mission")}`
								: "Add missions"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
