"use client";

import type {
	MissionInvalidRun,
	MissionOlderRun,
	MissionRunVersions,
	MissionRunWave,
	MissionTimeRow,
	MissionWaveBest,
} from "@hype/contracts/mission-times";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { type Column, DataTable } from "./data-table";
import { useMySteamId } from "./leaderboard-tables";
import { type BoardRun, RunNotes } from "./mission-run-notes";
import { missionRunHref } from "./mission-runs";
import { Stars, Team } from "./mission-team";
import { missionTime, runColumns } from "./mission-times";

const DATE = "text-muted-foreground";
const TEAM_CELL =
	"w-full max-sm:min-w-0 max-sm:max-w-0 max-sm:overflow-x-clip pl-4";
/** On a phone these stand under the time instead. */
const WIDE_ONLY = "hidden sm:table-cell";
/** On a tablet too: there the table has no room for these beside the team. */
const ROOMY_ONLY = "hidden @3xl:table-cell";

/** "Titan 3.2.2.793, mission file 3fa9c01e". */
const filesText = ({ mission, server }: MissionRunVersions): string =>
	[server && `Titan ${server}`, mission && `mission file ${mission}`]
		.filter(Boolean)
		.join(", ");

/** The waves of a run and the files it was played on, opened on demand. */
function RunWaves({
	versions,
	waves,
}: {
	versions?: MissionRunVersions;
	waves: MissionRunWave[];
}) {
	const files = versions ? filesText(versions) : "";
	return (
		<details>
			<summary className="w-fit cursor-pointer whitespace-nowrap rounded-sm py-1.5 pointer-coarse:py-3.5 text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
				{countLabel(waves.length, "wave")}
			</summary>
			<ol className="mt-1 mb-2 grid max-w-xl grid-cols-1 gap-x-6 gap-y-1 text-foreground text-xs sm:grid-cols-2 lg:grid-cols-3">
				{waves.map(({ exact, seconds, stars, wave }) => (
					<li className="flex items-center gap-3" key={wave}>
						<span className="text-muted-foreground">Wave {wave}</span>
						<span className="ml-auto font-semibold">
							{missionTime(seconds, exact)}
						</span>
						{stars === undefined ? null : <Stars stars={stars} />}
					</li>
				))}
			</ol>
			{files ? (
				<p className="mb-2 whitespace-normal text-muted-foreground text-xs">
					{files}
				</p>
			) : null}
		</details>
	);
}

/** The time, and under it what has no column of its own at that width. */
function TimeCell({
	children,
	completedAt,
	exact,
	href,
	notes,
	seconds,
}: {
	children?: ReactNode;
	completedAt: string;
	exact?: boolean;
	/** The page of the run, which the whole row opens too. */
	href?: Route;
	/** What only a roomy table has a column for. */
	notes?: ReactNode;
	seconds: number;
}) {
	const time = missionTime(seconds, exact);
	return (
		<>
			{href ? (
				<Link
					className="rounded-sm font-semibold tabular-nums outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={href}
					prefetch={false}
				>
					<span className="sr-only">Open the run, </span>
					{time}
				</Link>
			) : (
				<span className="font-semibold tabular-nums">{time}</span>
			)}
			{notes ? (
				<span className="block @3xl:hidden text-xs">{notes}</span>
			) : null}
			<span className="block text-xs sm:hidden">
				{children}
				<RelativeTime className={DATE} date={completedAt} withTitle />
			</span>
		</>
	);
}

const dateColumn = <T extends { completedAt: string }>(): Column<T> => ({
	align: "right",
	cell: (r) => <RelativeTime className={DATE} date={r.completedAt} withTitle />,
	className: WIDE_ONLY,
	header: "Date",
	id: "date",
	sort: (r) => r.completedAt,
});

const starsColumn = <T extends { stars?: number }>(): Column<T> => ({
	align: "right",
	cell: ({ stars }) => (stars === undefined ? null : <Stars stars={stars} />),
	className: WIDE_ONLY,
	header: "Stars",
	id: "stars",
	sort: (r) => r.stars ?? null,
});

/** A run that does not count has no place, and stays below the others. */
const rankColumn: Column<BoardRun> = {
	align: "right",
	cell: (r) => <span className="text-muted-foreground">{r.rank}</span>,
	className: "w-8 max-sm:[&:is(td)]:align-top",
	header: "#",
	id: "rank",
	sort: (r) => r.rank,
};

const lostColumn: Column<BoardRun> = {
	align: "right",
	cell: (r) => r.lostTries,
	className: ROOMY_ONLY,
	header: "Lost tries",
	id: "lost",
	sort: (r) => r.lostTries,
};

const gradeColumn: Column<BoardRun> = {
	align: "center",
	cell: ({ creditGrade }) =>
		creditGrade === undefined ? null : <b>{creditGrade}</b>,
	className: ROOMY_ONLY,
	header: "Credits",
	id: "grade",
};

/** The viewer's own runs are tinted, runs that do not count are grey. */
function runTint(run: BoardRun, me: string | null): string | undefined {
	if (run.invalid) {
		return "[&>td]:bg-muted/60 [&>td]:text-muted-foreground";
	}
	return me && run.players.some((p) => p.steamId === me)
		? "[&>td]:bg-brand/15"
		: undefined;
}

/**
 * The fastest teams on a mission, then the runs that do not count when those
 * are asked for. Extra columns show once runs have them. A row opens its run.
 */
export function MissionTimesTable({
	caption,
	empty,
	invalid = [],
	rows,
	x1000,
}: {
	caption: string;
	empty: ReactNode;
	invalid?: MissionInvalidRun[];
	rows: MissionTimeRow[];
	x1000: boolean;
}) {
	const me = useMySteamId();
	const runs: BoardRun[] = [
		...rows,
		...invalid.map((run) => ({ ...run, rank: null })),
	];
	const has = runColumns(runs);
	const columns: Column<BoardRun>[] = [
		rankColumn,
		{
			align: "right",
			cell: ({
				completedAt,
				creditGrade,
				exact,
				id,
				lostTries,
				seconds,
				stars,
			}) => (
				<TimeCell
					completedAt={completedAt}
					exact={exact}
					href={missionRunHref(id)}
					notes={
						<>
							{lostTries > 0 ? (
								<span className="block text-muted-foreground">
									{lostTries} lost {lostTries === 1 ? "try" : "tries"}
								</span>
							) : null}
							{creditGrade === undefined ? null : (
								<span className="block">Credits {creditGrade}</span>
							)}
						</>
					}
					seconds={seconds}
				>
					{stars === undefined ? null : (
						<span className="block">
							<Stars stars={stars} />
						</span>
					)}
				</TimeCell>
			),
			className: "w-px max-sm:[&:is(td)]:align-top",
			header: "Time",
			id: "time",
			sort: (r) => r.seconds,
		},
		...(has.lostTries ? [lostColumn] : []),
		...(has.stars ? [starsColumn<BoardRun>()] : []),
		...(has.creditGrade ? [gradeColumn] : []),
		{
			cell: (r) => (
				<>
					<Team me={me} players={r.players} waves={r.waves} />
					<RunNotes run={r} x1000={x1000}>
						{r.waveTimes.length > 0 ? (
							<RunWaves versions={r.versions} waves={r.waveTimes} />
						) : null}
					</RunNotes>
				</>
			),
			className: TEAM_CELL,
			header: "Players",
			id: "players",
		},
		dateColumn<BoardRun>(),
	];
	return (
		<DataTable
			caption={caption}
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty={empty}
			name="mission-times"
			noun={invalid.length > 0 ? "runs" : "teams"}
			// Runs that do not count are last: they must not wait for more rows.
			pageSize={invalid.length > 0 ? 50 : 25}
			rowClassName={(r) => runTint(r, me)}
			rowHref={(r) => missionRunHref(r.id)}
			rowKey={(r) => r.id}
			rows={runs}
		/>
	);
}

/**
 * Runs from before the ranked rules, fastest first, without a rank. A row opens
 * its run.
 */
export function MissionOlderTable({
	caption,
	rows,
}: {
	caption: string;
	rows: MissionOlderRun[];
}) {
	const me = useMySteamId();
	const columns: Column<MissionOlderRun>[] = [
		{
			align: "right",
			cell: (r) => (
				<TimeCell
					completedAt={r.completedAt}
					href={missionRunHref(r.id)}
					seconds={r.seconds}
				/>
			),
			className: "w-px max-sm:[&:is(td)]:align-top",
			header: "Time",
			id: "time",
			sort: (r) => r.seconds,
		},
		{
			cell: (r) => <Team me={me} players={r.players} />,
			className: TEAM_CELL,
			header: "Players",
			id: "players",
		},
		dateColumn<MissionOlderRun>(),
	];
	return (
		<DataTable
			caption={caption}
			columns={columns}
			defaultSort={{ desc: false, id: "time" }}
			name="mission-times-older"
			noun="teams"
			rowHref={(r) => missionRunHref(r.id)}
			rowKey={(r) => r.id}
			rows={rows}
		/>
	);
}

/** The best time of each wave of a mission. */
export function MissionWavesTable({
	caption,
	rows,
}: {
	caption: string;
	rows: MissionWaveBest[];
}) {
	const me = useMySteamId();
	const columns: Column<MissionWaveBest>[] = [
		{
			cell: (r) => r.wave,
			className: "w-8 pl-4 max-sm:[&:is(td)]:align-top",
			header: "Wave",
			id: "wave",
			sort: (r) => r.wave,
		},
		{
			align: "right",
			cell: ({ completedAt, exact, seconds, stars }) => (
				<TimeCell completedAt={completedAt} exact={exact} seconds={seconds}>
					{stars === undefined ? null : (
						<span className="block">
							<Stars stars={stars} />
						</span>
					)}
				</TimeCell>
			),
			className: "w-px max-sm:[&:is(td)]:align-top",
			header: "Time",
			id: "time",
			sort: (r) => r.seconds,
		},
		...(rows.some((r) => r.stars !== undefined)
			? [starsColumn<MissionWaveBest>()]
			: []),
		{
			cell: (r) => <Team me={me} players={r.players} />,
			className: TEAM_CELL,
			header: "Players",
			id: "players",
		},
		dateColumn<MissionWaveBest>(),
	];
	return (
		<DataTable
			caption={caption}
			columns={columns}
			defaultSort={{ desc: false, id: "wave" }}
			name="mission-waves"
			noun="waves"
			rowKey={(r) => String(r.wave)}
			rows={rows}
		/>
	);
}
