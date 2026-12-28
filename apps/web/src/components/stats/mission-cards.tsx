"use client";

import { mapNames } from "@hype/contracts/map-names";
import { missionDifficulty } from "@hype/contracts/mission-difficulty";
import {
	type MissionBestStars,
	type MissionTimeMap,
	type MissionTimeMission,
	openingGroup,
} from "@hype/contracts/mission-times";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useMemo } from "react";

import { MapPicture } from "@/components/servers/map-picture";
import { prettyMap } from "@/components/servers/rotation-model";
import { RevealEnd, useReveal } from "@/components/site/reveal-end";
import { SearchField } from "@/components/site/search-field";
import { useKeptText } from "@/components/site/use-kept-text";
import { countLabel } from "@/lib/format";

import { missionMapHref } from "./mission-path";
import { Stars } from "./mission-team";
import { bestTime, missionTimesHref, mostStars } from "./mission-times";
import { useMyStars } from "./use-my-stars";

/** Maps shown at first, and with each step. */
const MAPS = 24;
const GRID = "grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4";

/** A map's picture with a link over the whole card. */
function Card({
	children,
	href,
	map,
	picture,
	title,
}: {
	children: ReactNode;
	href: Route;
	map: string;
	/** The map's picture, when it came with the page. */
	picture?: string;
	title: string;
}) {
	return (
		<article className="relative flex w-full flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring">
			<MapPicture className="aspect-[16/10] w-full" cover={picture} map={map} />
			<div className="min-w-0 space-y-1 p-3 sm:p-4">
				<h3 className="break-words font-display font-extrabold text-[15px] uppercase leading-tight sm:text-lg">
					<Link
						className="outline-none after:absolute after:inset-0 focus-visible:underline"
						href={href}
					>
						{title}
					</Link>
				</h3>
				{children}
			</div>
		</article>
	);
}

/** The most stars so far, and the viewer's own. */
function CardStars({
	mine,
	mission,
}: {
	mine: MissionBestStars | undefined;
	mission: MissionTimeMission;
}) {
	const opening = openingGroup(mission);
	const most = mostStars(mission.stars, opening);
	if (!most) {
		return null;
	}
	const own = mostStars(mine, opening);
	return (
		<p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-xs">
			<b className="text-foreground text-sm">
				<Stars stars={most.stars} />
			</b>
			<span>
				best
				{most.group === opening ? "" : ` (${most.group.label.toLowerCase()})`}
				{own ? "," : ""}
			</span>
			{own ? (
				<>
					<span>yours</span>
					<b className="text-foreground text-sm">
						<Stars stars={own.stars} />
					</b>
				</>
			) : null}
		</p>
	);
}

/** Missions with their best time. On a map's page the map is left out. */
export function MissionCards({
	missions,
	pictures,
	withMap = false,
}: {
	missions: MissionTimeMission[];
	/** The maps' pictures of the first missions, sent with the page. */
	pictures: string[];
	withMap?: boolean;
}) {
	const reveal = useReveal(missions.length, MAPS);
	const mine = useMyStars();
	return (
		<div className="space-y-4">
			<ul className={GRID}>
				{missions.slice(0, reveal.shown).map((mission, i) => {
					const best = bestTime(mission);
					const map = prettyMap(mission.map);
					const facts = [
						withMap && map !== mission.name ? map : null,
						missionDifficulty(mission),
						mission.waves === null ? null : countLabel(mission.waves, "wave"),
					].filter(Boolean);
					return (
						<li className="flex" key={mission.id}>
							<Card
								href={missionTimesHref(mission.id)}
								map={mission.map}
								picture={pictures[i]}
								title={mission.name}
							>
								<p className="text-muted-foreground text-xs">
									{facts.join(", ")}
								</p>
								{best ? (
									<p className="text-sm">
										<b className="tabular-nums">{best}</b>{" "}
										<span className="whitespace-nowrap text-muted-foreground text-xs">
											best time, {countLabel(mission.runs, "run")}
										</span>
									</p>
								) : (
									<p className="text-muted-foreground text-sm">No time yet</p>
								)}
								<CardStars mine={mine?.get(mission.id)} mission={mission} />
							</Card>
						</li>
					);
				})}
			</ul>
			<RevealEnd noun="missions" reveal={reveal} />
		</div>
	);
}

/** Every map with missions, found by its name. */
export function MissionMaps({ maps }: { maps: MissionTimeMap[] }) {
	const [query, setQuery] = useKeptText("mission-maps");
	const names = useMemo(() => mapNames(maps.map(({ map }) => map)), [maps]);
	const nameOf = (map: string) => names.get(map) ?? prettyMap(map);
	const wanted = query.trim().toLowerCase();
	// By its name, or by its file, typed with or without the lines.
	const found = wanted
		? maps.filter(({ map }) =>
				[map, map.replaceAll("_", " "), nameOf(map).toLowerCase()].some(
					(text) => text.includes(wanted)
				)
			)
		: maps;
	const reveal = useReveal(found.length, MAPS, wanted);
	return (
		<div className="space-y-4">
			<SearchField
				className="sm:max-w-xs"
				label="Find a map"
				onChange={setQuery}
				placeholder="Find a map"
				value={query}
			/>
			<p className="sr-only" role="status">
				{countLabel(found.length, "map")}
			</p>
			{found.length === 0 ? (
				<p className="rounded-lg bg-muted/60 px-4 py-8 text-center text-muted-foreground text-sm">
					No map with that name has missions.
				</p>
			) : (
				<ul className={GRID}>
					{found.slice(0, reveal.shown).map(({ map, missions, timed }) => (
						<li className="flex" key={map}>
							<Card href={missionMapHref(map)} map={map} title={nameOf(map)}>
								<p className="text-muted-foreground text-xs">
									{countLabel(missions, "mission")}
									{timed > 0 ? `, ${timed} with times` : ""}
								</p>
							</Card>
						</li>
					))}
				</ul>
			)}
			<RevealEnd noun="maps" reveal={reveal} />
		</div>
	);
}
