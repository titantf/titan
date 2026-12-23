"use client";

import type {
	ListedMission,
	MissionPoolEntry,
} from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import { PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import type { ListFilter } from "@/components/admin/kit/list-tools-rows";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { countLabel } from "@/lib/format";

import { useDialogTarget } from "../staff-list-parts";
import { AddMissionsDialog } from "./add-missions-dialog";
import {
	addMissions,
	changeEntries,
	groupByMap,
	type MissionRow,
	missionRows,
	moveInMap,
	removeEntries,
} from "./mission-draft";
import { MissionMapGroup } from "./mission-map-group";
import type { RowActions } from "./mission-row";
import { missionText } from "./mission-words";
import { PickToolbar } from "./pick-toolbar";
import type { MissionDraftState } from "./use-mission-draft";

/** Maps drawn at once; "Show more" and a search bring the rest. */
const MAPS_STEP = 40;
/** With this many maps or fewer they are open from the start. */
const OPEN_UP_TO = 5;

const FILTERS: readonly ListFilter<MissionRow>[] = [
	{ label: "On", match: (row) => row.entry.on, value: "on" },
	{ label: "Off", match: (row) => !row.entry.on, value: "off" },
	{
		label: "More often",
		match: (row) => row.entry.weight > 1,
		value: "often",
	},
	{
		label: "Not on the list",
		match: (row) => row.mission === null,
		value: "gone",
	},
];

const rowText = ({ entry, mission }: MissionRow) =>
	mission ? missionText(mission) : `${entry.map} ${entry.mission}`;

/** The missions of a pool by map. Every change waits for Save. */
export function MissionsPanel({
	canEdit,
	edit,
	missions,
}: {
	canEdit: boolean;
	edit: MissionDraftState;
	missions: readonly ListedMission[];
}) {
	const { entries } = edit.draft;
	const adding = useDialogTarget<true>();
	const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
	/** Maps staff opened or closed; the others follow OPEN_UP_TO. */
	const [opened, setOpened] = useState<Record<string, boolean>>({});
	const [mapsShown, setMapsShown] = useState(MAPS_STEP);
	/** Read out after a change: the list moves in silence otherwise. */
	const [said, setSaid] = useState("");
	const rows = useMemo(
		() => missionRows(entries, missions),
		[entries, missions]
	);
	const totals = useMemo(
		() =>
			new Map(
				groupByMap(rows).map((group) => [group.map.toLowerCase(), group.rows])
			),
		[rows]
	);
	const { shown, tools } = useListTools({
		filters: FILTERS,
		rows,
		sorts: [],
		textOf: rowText,
	});
	const groups = groupByMap(shown);
	const picked = new Set(
		shown.filter((row) => marked.has(row.key)).map((row) => row.key)
	);

	const setEntries = (next: MissionPoolEntry[], what: string) => {
		edit.setDraft({ entries: next });
		setSaid(what);
	};
	const mark = (keys: readonly string[], on: boolean) => {
		const next = new Set(marked);
		for (const key of keys) {
			if (on) {
				next.add(key);
			} else {
				next.delete(key);
			}
		}
		setMarked(next);
	};
	const remove = (keys: ReadonlySet<string>) => {
		setEntries(
			removeEntries(entries, keys),
			`${countLabel(keys.size, "mission")} removed`
		);
		mark([...keys], false);
	};
	const actions: RowActions = {
		onChange: (key, patch) =>
			edit.setDraft({ entries: changeEntries(entries, new Set([key]), patch) }),
		onPick: mark,
		onRemove: (key) => remove(new Set([key])),
	};
	const add = () => adding.show(true);
	const onCount = entries.filter((entry) => entry.on).length;

	return (
		<Panel aria-label="Missions" className="min-w-0 space-y-3">
			<PanelTitle
				actions={
					canEdit ? (
						<Button onClick={add}>
							<PlusIcon data-icon="inline-start" />
							Add missions
						</Button>
					) : null
				}
				hint="The number is how often the random pick takes a mission: 2× is twice as often as 1×."
				title={`${countLabel(entries.length, "mission")}, ${onCount} on`}
			/>
			<ListTools
				label="Search missions"
				placeholder="Map, mission, maker or difficulty"
				tools={tools}
			/>
			{canEdit && entries.length > 0 ? (
				<PickToolbar
					onChange={(patch) =>
						setEntries(
							changeEntries(entries, picked, patch),
							`${countLabel(picked.size, "mission")} changed`
						)
					}
					onPickAll={(on) =>
						mark(
							shown.map((row) => row.key),
							on
						)
					}
					onRemove={() => remove(picked)}
					picked={picked.size}
					shown={shown.length}
				/>
			) : null}
			{groups.length > 0 ? (
				<div
					className="-mx-2 max-h-[65dvh] overflow-y-auto overscroll-contain md:max-h-[48rem]"
					data-row-scroll=""
				>
					<ul aria-label="Missions by map">
						{groups.slice(0, mapsShown).map((group) => {
							const all = totals.get(group.map.toLowerCase()) ?? group.rows;
							const open = opened[group.map] ?? groups.length <= OPEN_UP_TO;
							return (
								<MissionMapGroup
									actions={actions}
									canEdit={canEdit}
									group={group}
									key={group.map}
									on={all.filter((row) => row.entry.on).length}
									onMove={(key, to) =>
										setEntries(
											moveInMap(entries, key, to),
											`Now number ${to + 1} of ${all.length}`
										)
									}
									onToggle={() =>
										setOpened((old) => ({ ...old, [group.map]: !open }))
									}
									open={open}
									picked={picked}
									total={all.length}
								/>
							);
						})}
					</ul>
					{groups.length > mapsShown ? (
						<div className="p-3">
							<Button
								onClick={() => setMapsShown(mapsShown + MAPS_STEP)}
								size="sm"
								variant="outline"
							>
								Show more maps ({groups.length - mapsShown} left)
							</Button>
						</div>
					) : null}
				</div>
			) : null}
			{entries.length > 0 && groups.length === 0 ? (
				<NoListMatch noun="missions" tools={tools} />
			) : null}
			{entries.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground text-sm">
					No missions yet. A map that no pool names plays every mission
					installed on the server.
				</p>
			) : null}
			<p className="sr-only" role="status">
				{said}
			</p>
			<AddMissionsDialog
				entries={entries}
				key={`add-${adding.id}`}
				missions={missions}
				onAdd={(added) =>
					setEntries(
						addMissions(entries, added),
						`${countLabel(added.length, "mission")} added`
					)
				}
				onOpenChange={adding.setOpen}
				open={adding.open}
			/>
		</Panel>
	);
}
