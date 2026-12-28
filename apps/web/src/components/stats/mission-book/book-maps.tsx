"use client";

// The maps of the MvM Book (#4074) under the shared search, filter and sort
// bar: each with its picture, its own progress, its Legendary Chest and its
// missions.
import { mapNames } from "@hype/contracts/map-names";
import type {
	BookMapChest,
	MissionBook,
	MissionBookTotals,
} from "@hype/contracts/mission-book";
import { MVM_RECORD_REWARDS } from "@hype/game-contract/domains/presentation-gamemodes/mvm-record-numbers";
import { ListReset } from "@hype/ui/components/list-reset";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useMemo, useState } from "react";

import { ListBar, ListLine, NoMatch } from "@/components/items/picker/list-bar";
import { MapPicture } from "@/components/servers/map-picture";
import { prettyMap } from "@/components/servers/rotation-model";
import type { ServerView } from "@/components/servers/types";
import { useLiveServers } from "@/components/servers/use-live-servers";
import { RevealEnd, useReveal } from "@/components/site/reveal-end";
import { formatNumberFull } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

import { missionMapHref } from "../mission-path";
import { ChestPicture } from "../mission-star-rewards";
import { BookBar } from "./book-bar";
import { MissionCard } from "./book-mission";
import {
	BOOK_SORT_NAMES,
	BOOK_SORTS,
	BOOK_STATE_NAMES,
	BOOK_STATES,
	bookMaps,
	liveMissions,
	MVM_BOOK_LIST,
	PROFILE_MVM_BOOK_LIST,
	type ShownMap,
	stateCounts,
} from "./book-model";
import { mapChestLine } from "./book-text";

/** Maps shown at first, and with each step. */
const MAPS = 8;
const MAP_CHEST = MVM_RECORD_REWARDS.map.chest;
const STATE_NAMES: Readonly<Record<string, string>> = BOOK_STATE_NAMES;

/** The chest for 5 stars on every mission of the map. */
function MapChest({ chest }: { chest: BookMapChest }) {
	return (
		<div className="flex items-center gap-2.5 max-sm:w-full">
			<span className={cn("shrink-0", chest.earned || "opacity-35 grayscale")}>
				<ChestPicture chest={MAP_CHEST} />
			</span>
			<p className="min-w-0 text-sm sm:max-w-44">
				<b className="block" style={{ color: qualityTextColor(MAP_CHEST) }}>
					{MAP_CHEST} Chest
				</b>
				<span className="flex items-center gap-1 text-muted-foreground text-xs">
					{chest.earned ? (
						<CheckIcon aria-hidden className="size-3.5 text-success" />
					) : null}
					{mapChestLine(chest)}
				</span>
			</p>
		</div>
	);
}

/** Its own progress; nothing for a map with no mission that counts. */
function MapProgress({
	totals: { fiveStars, missions, starChests },
}: {
	totals: MissionBookTotals;
}) {
	if (missions.of === 0) {
		return null;
	}
	return (
		<div className="max-w-md space-y-1">
			<BookBar count={missions} label="Finished" />
			<p className="text-muted-foreground text-xs tabular-nums">
				{fiveStars.done} / {fiveStars.of} with 5 stars, {starChests.done} /{" "}
				{starChests.of} star chests
			</p>
		</div>
	);
}

function MapSection({
	live,
	shown: {
		book: { chest, map },
		missions,
		name,
		totals,
	},
}: {
	live: ReadonlyMap<string, ServerView>;
	shown: ShownMap;
}) {
	return (
		<section
			aria-label={name}
			className="space-y-3 rounded-xl bg-tint p-3 sm:p-4"
		>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
				<MapPicture
					className="aspect-[16/10] w-24 shrink-0 rounded-lg sm:w-40"
					map={map}
					mode="mvm"
					px={160}
				/>
				<div className="min-w-0 flex-1 space-y-1.5">
					<h2 className="break-words font-display font-extrabold text-lg uppercase leading-tight sm:text-xl">
						<Link
							className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							href={missionMapHref(map)}
							prefetch={false}
						>
							{name}
						</Link>
					</h2>
					<MapProgress totals={totals} />
				</div>
				{chest ? <MapChest chest={chest} /> : null}
			</div>
			<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{missions.map((mission) => (
					<li className="flex min-w-0" key={mission.id}>
						<MissionCard
							map={map}
							mission={mission}
							server={live.get(mission.id)}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}

/** Every map of the book, narrowed to what is looked for. */
export function BookMaps({
	book: { maps },
	inProfile,
}: {
	book: MissionBook;
	/** On a profile's Collection tab. */
	inProfile: boolean;
}) {
	const { changed, pending, reset, set, values } = useListMemory(
		inProfile ? PROFILE_MVM_BOOK_LIST : MVM_BOOK_LIST,
		useSearchParams()
	);
	const [search, setSearch] = useState("");
	const typed = useDeferredValue(search);
	const { sort, state } = values;
	const names = useMemo(() => mapNames(maps.map(({ map }) => map)), [maps]);
	const shown = useMemo(
		() =>
			bookMaps(
				maps,
				{ search: typed, sort, state },
				(map) => names.get(map) ?? prettyMap(map)
			),
		[maps, names, sort, state, typed]
	);
	const servers = useLiveServers()?.servers;
	const live = useMemo(
		() => liveMissions(maps, servers ?? []),
		[maps, servers]
	);
	const facets = useMemo(() => stateCounts(maps), [maps]);
	const reveal = useReveal(
		shown.length,
		MAPS,
		JSON.stringify([typed, sort, state])
	);
	const count = (list: readonly { missions: readonly unknown[] }[]): number =>
		list.reduce((sum, { missions }) => sum + missions.length, 0);
	const all = count(maps);
	const found = count(shown);
	const clear = () => {
		setSearch("");
		set({ state: "" });
	};
	return (
		<div className="space-y-3" {...pending}>
			<div className="space-y-2">
				<ListBar
					filters={[
						{
							anyLabel: "All missions",
							display: (value) => STATE_NAMES[value] ?? value,
							facets,
							label: "Show",
							onChange: (value) =>
								set({ state: BOOK_STATES.find((one) => one === value) ?? "" }),
							value: state,
						},
					]}
					noun="missions"
					onClear={() => set({ state: "" })}
					search={{
						label: "Search missions",
						onChange: setSearch,
						placeholder: "Search map or mission",
						value: search,
					}}
					shown={found}
					sort={{
						labels: BOOK_SORT_NAMES,
						onChange: (value) =>
							set({ sort: BOOK_SORTS.find((one) => one === value) ?? "map" }),
						options: BOOK_SORTS,
						value: sort,
					}}
				/>
				<ListLine
					action={
						<ListReset
							changed={changed || search !== ""}
							onReset={() => {
								setSearch("");
								reset();
							}}
						/>
					}
					status={
						found === all
							? `${formatNumberFull(all)} missions`
							: `${formatNumberFull(found)} of ${formatNumberFull(all)} missions`
					}
				/>
			</div>
			{shown.slice(0, reveal.shown).map((map) => (
				<MapSection key={map.book.map} live={live} shown={map} />
			))}
			{shown.length === 0 ? (
				<NoMatch onClear={clear} title="No mission matches" />
			) : null}
			<RevealEnd noun="maps" reveal={reveal} />
		</div>
	);
}
