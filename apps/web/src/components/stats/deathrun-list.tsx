import { DEATHRUN_GROUPS, type DeathrunRecord } from "@hype/contracts/deathrun";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { MapPicture } from "@/components/servers/map-picture";
import { prettyMap } from "@/components/servers/rotation-model";
import { RelativeTime } from "@/components/site/relative-time";

import { deathrunHref } from "./deathrun-records";
import { missionTime } from "./mission-times";
import { PlayerCell, SteamName } from "./player-cell";
import { RunMarks } from "./run-marks";

const SECOND = 1000;

/** What was special about a run: "x1000 weapons, Free run, HK 1". */
const factsOf = ({ finishes, group, runs, server }: DeathrunRecord): string =>
	[
		group === "normal" ? null : DEATHRUN_GROUPS[group],
		runs === "free" ? "Free run" : null,
		server?.name,
		finishes > 1 ? `Finished ${finishes} times` : null,
	]
		.filter(Boolean)
		.join(", ");

interface Shown {
	/** The rows stand on a card, not on the page. */
	inCard?: boolean;
	/** The SteamID64 of the viewer: their rows say "You". */
	me?: string | null;
	/** Off on the page of one map. */
	showMap?: boolean;
	/** Off on the profile of the runner. */
	showPlayer?: boolean;
}

function Row({
	inCard,
	me,
	record,
	showMap,
	showPlayer,
}: Shown & { record: DeathrunRecord }) {
	const { date, map, ms, player, rank, steamId } = record;
	const facts = factsOf(record);
	return (
		<li
			className={cn(
				"flex items-center gap-3 rounded-xl p-3",
				inCard ? "bg-tint" : "bg-card"
			)}
		>
			{showMap ? (
				<MapPicture
					className="aspect-[16/10] h-fit w-16 shrink-0 rounded-lg sm:w-24"
					map={map}
				/>
			) : null}
			<div className="min-w-0 flex-1 space-y-1 text-sm">
				{showMap ? (
					<Link
						className="block w-fit max-w-full truncate rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						href={deathrunHref({ map })}
						prefetch={false}
					>
						{prettyMap(map)}
					</Link>
				) : null}
				{showPlayer ? (
					<div className="flex min-w-0 items-center gap-2">
						{player ? (
							<PlayerCell player={player} showLevel={false} />
						) : (
							<SteamName name={steamId} steamId={steamId} />
						)}
						{me === steamId ? (
							<span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 font-bold text-[10px] text-brand-foreground uppercase leading-none">
								You
							</span>
						) : null}
					</div>
				) : null}
				<p className="text-muted-foreground text-xs">
					{facts ? `${facts} · ` : null}
					<RelativeTime date={date} withTitle />
				</p>
			</div>
			<span className="shrink-0 text-right text-sm">
				<b className="block tabular-nums">{missionTime(ms / SECOND, true)}</b>
				<RunMarks rank={rank} />
			</span>
		</li>
	);
}

/** Best times of runners: on the records page, a map's page and a profile. */
export function DeathrunList({
	records,
	showMap = true,
	showPlayer = true,
	...shown
}: Shown & { records: readonly DeathrunRecord[] }) {
	return (
		<ul className="space-y-2">
			{records.map((record) => (
				<Row
					key={`${record.steamId}:${record.map}:${record.group}:${record.runs}`}
					record={record}
					showMap={showMap}
					showPlayer={showPlayer}
					{...shown}
				/>
			))}
		</ul>
	);
}
