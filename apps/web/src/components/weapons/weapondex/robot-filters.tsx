"use client";

import { useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { countLabel } from "@/lib/format";

import {
	type PickRow,
	pickRows,
	WEAPON_SEARCH_MAX,
	type WeaponFilters,
} from "./dex-list";
import { DexPicker } from "./dex-picker";
import { useDexMissions, useRobotNames } from "./use-weapondex";

const FAILED = "Couldn't load the list.";

interface PartProps {
	filters: WeaponFilters;
	inDrawer: boolean;
	set: (patch: Partial<WeaponFilters>) => void;
}

/** A picker of a list that is read once, as it is first opened. */
function ListPicker({
	anyLabel,
	failed,
	noun,
	onRetry,
	rows,
	value,
	...picker
}: {
	anyLabel: string;
	failed: boolean;
	inDrawer: boolean;
	label: string;
	/** "map": for how many more there are. */
	noun: string;
	onOpen: () => void;
	onPick: (id: string) => void;
	onRetry: () => void;
	/** Undefined until it is read. */
	rows: readonly PickRow[] | undefined;
	search: string;
	value: string;
}) {
	const [text, setText] = useState("");
	const shown = pickRows(rows ?? [], text);

	const noteOf = () => {
		if (!rows) {
			return failed ? FAILED : "Loading…";
		}
		if (shown.rows.length === 0) {
			return `No ${noun} by that name.`;
		}
		return shown.more > 0
			? `${countLabel(shown.more, `more ${noun}`)}. Type to find them.`
			: null;
	};
	const faceOf = () => {
		if (!value) {
			return anyLabel;
		}
		if (!rows) {
			return failed ? "1 picked" : "Loading…";
		}
		// A shared link can outlive its map or mission.
		return rows.find(({ id }) => id === value)?.name ?? "Not in play now";
	};
	return (
		<DexPicker
			{...picker}
			anyLabel={anyLabel}
			face={faceOf()}
			note={noteOf()}
			onRetry={failed && !rows ? onRetry : undefined}
			onText={setText}
			rows={shown.rows}
			text={text}
			value={value}
		/>
	);
}

/** A map, then a mission: of that map once one is picked. */
function MissionFilters({ filters, inDrawer, set }: PartProps) {
	const { map, mission } = filters;
	const [opened, setOpened] = useState(false);
	const { data, isError, refetch } = useDexMissions(
		opened || Boolean(map || mission)
	);
	const titles = new Map(data?.maps.map(({ id, title }) => [id, title]));
	const missions = data?.missions
		.filter((entry) => !map || entry.map === map)
		.map(({ id, map: on, name }) => ({ id, name, note: titles.get(on) ?? "" }));

	const pickMap = (next: string) => {
		const of = data?.missions.find(({ id }) => id === mission)?.map;
		// A mission of another map would leave the list empty.
		set({ map: next, mission: next && of !== next ? "" : mission });
	};
	const shared = {
		failed: isError,
		inDrawer,
		onOpen: () => setOpened(true),
		onRetry: () => {
			refetch();
		},
	};
	return (
		<>
			<ListPicker
				{...shared}
				anyLabel="All maps"
				label="Map"
				noun="map"
				onPick={pickMap}
				rows={data?.maps.map(({ id, title }) => ({ id, name: title }))}
				search="Search maps"
				value={map}
			/>
			<ListPicker
				{...shared}
				anyLabel="All missions"
				label="Mission"
				noun="mission"
				onPick={(next) => set({ mission: next })}
				rows={missions}
				search="Search missions"
				value={mission}
			/>
		</>
	);
}

/** Too many names for one list, so the server looks for what is typed. */
function RobotFilter({ filters, inDrawer, set }: PartProps) {
	const { robot } = filters;
	const [opened, setOpened] = useState(false);
	const [text, setText] = useState("");
	const typed = text.trim();
	const asked = useDebouncedValue(typed, 300);
	const { data, isError, refetch } = useRobotNames(asked, opened);
	const names = typed && typed === asked ? data?.names : undefined;
	const failed = isError && typed !== "" && typed === asked && !names;

	const noteOf = () => {
		if (!typed) {
			return "Type the name of a robot.";
		}
		if (failed) {
			return FAILED;
		}
		if (!names) {
			return "Searching…";
		}
		return names.length === 0 ? "No robot by that name." : null;
	};
	const picked = !typed && robot ? [robot] : [];
	return (
		<DexPicker
			anyLabel="All robots"
			face={robot || "All robots"}
			inDrawer={inDrawer}
			label="Robot"
			note={noteOf()}
			onOpen={() => setOpened(true)}
			onPick={(next) => set({ robot: next })}
			onRetry={
				failed
					? () => {
							refetch();
						}
					: undefined
			}
			onText={(next) => setText(next.slice(0, WEAPON_SEARCH_MAX))}
			rows={(names ?? picked).map((name) => ({ id: name, name }))}
			search="Search robots"
			text={text}
			value={robot}
		/>
	);
}

/** The filters of the Weapondex about the robots that carry a weapon. */
export function RobotFilters(props: PartProps) {
	return (
		<>
			<MissionFilters {...props} />
			<RobotFilter {...props} />
		</>
	);
}
