"use client";

import type { MissionTimeRow } from "@hype/contracts/mission-times";
import { StarIcon } from "lucide-react";
import { RelativeTime } from "@/components/site/relative-time";
import { type Column, DataTable } from "./data-table";
import { rank, useMySteamId } from "./leaderboard-tables";
import { joinedMidway, missionTime, runColumns } from "./mission-times";
import { PlayerCell, SteamName } from "./player-cell";

/**
 * The team at the finish: side by side, one below the other on a phone.
 * Someone who joined midway stays listed, with the waves they played.
 */
function Team({ me, run }: { me: string | null; run: MissionTimeRow }) {
	return (
		<ul className="flex flex-wrap gap-x-4 gap-y-1 max-sm:flex-col">
			{run.players.map((member) => {
				const { player, steamId } = member;
				const midway = joinedMidway(member, run);
				return (
					<li className="min-w-0 sm:max-w-64" key={steamId}>
						<div className="flex min-w-0 items-center gap-2">
							{player ? (
								<PlayerCell nameFirst player={player} showLevel={false} />
							) : (
								<span className="text-muted-foreground">
									<SteamName name={steamId} steamId={steamId} />
								</span>
							)}
							{me === steamId ? (
								<span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 font-bold text-[10px] text-brand-foreground uppercase leading-none">
									You
								</span>
							) : null}
						</div>
						{midway ? (
							<span className="block text-muted-foreground text-xs">
								{midway}
							</span>
						) : null}
					</li>
				);
			})}
		</ul>
	);
}

const DATE = "text-muted-foreground";

const starsColumn: Column<MissionTimeRow> = {
	align: "right",
	cell: ({ stars }) =>
		stars === undefined ? null : (
			<span className="inline-flex items-center gap-1">
				{stars}
				<StarIcon
					aria-hidden
					className="size-3.5 fill-current text-brand-text"
				/>
			</span>
		),
	header: "Stars",
	id: "stars",
	sort: (r) => r.stars ?? null,
};

const gradeColumn: Column<MissionTimeRow> = {
	align: "center",
	cell: ({ creditGrade }) =>
		creditGrade === undefined ? null : <b>{creditGrade}</b>,
	header: "Credit grade",
	id: "grade",
};

/** The fastest teams on a mission. Stars and credit grade show once runs have them. */
export function MissionTimesTable({
	caption,
	empty,
	rows,
}: {
	caption: string;
	empty: string;
	rows: MissionTimeRow[];
}) {
	const me = useMySteamId();
	const has = runColumns(rows);
	const columns: Column<MissionTimeRow>[] = [
		{ ...rank<MissionTimeRow>(), className: "w-8 max-sm:align-top" },
		{
			align: "right",
			cell: (r) => (
				<>
					<span className="font-semibold tabular-nums">
						{missionTime(r.seconds)}
					</span>
					{/* On a phone the date has no column of its own. */}
					<span className="block text-xs sm:hidden">
						<RelativeTime className={DATE} date={r.completedAt} withTitle />
					</span>
				</>
			),
			className: "w-px max-sm:align-top",
			header: "Time",
			id: "time",
			sort: (r) => r.seconds,
		},
		...(has.stars ? [starsColumn] : []),
		...(has.creditGrade ? [gradeColumn] : []),
		{
			cell: (r) => <Team me={me} run={r} />,
			className:
				"w-full max-sm:min-w-0 max-sm:max-w-0 max-sm:overflow-x-clip pl-4",
			header: "Players",
			id: "players",
		},
		{
			align: "right",
			cell: (r) => (
				<RelativeTime className={DATE} date={r.completedAt} withTitle />
			),
			className: "hidden sm:table-cell",
			header: "Date",
			id: "date",
			sort: (r) => r.completedAt,
		},
	];
	return (
		<DataTable
			caption={caption}
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty={empty}
			noun="teams"
			pageSize={25}
			rowClassName={(r) =>
				me && r.players.some((p) => p.steamId === me)
					? "[&>td]:bg-brand/15"
					: undefined
			}
			rowKey={(r) => String(r.rank)}
			rows={rows}
		/>
	);
}
