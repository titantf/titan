// The time needed for each star count on a mission's page (#1893).
import type {
	MissionStars,
	MissionWaveTimes,
} from "@hype/contracts/mission-stars";
import { MVM_RATING } from "@hype/game-contract";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { Route } from "next";
import Link from "next/link";

import { docsUrl } from "@/components/core/docs-link";

import { MissionHeading } from "./mission-heading";
import { Stars } from "./mission-team";
import { missionTime, teamLabel } from "./mission-times";

const COUNTS = [5, 4, 3, 2] as const;
const CELL = "whitespace-nowrap px-2 py-1.5";

interface Row {
	estimated?: boolean;
	href?: Route;
	label: string;
	strong?: boolean;
	/** Empty for a wave nobody knows the length of. */
	times: MissionWaveTimes;
}

/** The mission and its waves for the picked team, else a row per team size. */
function rowsOf(
	{ teams }: MissionStars,
	size: number | null,
	teamHref: (size: number) => Route
): { estimated: boolean; picked: number | null; rows: Row[] } {
	const picked =
		teams.find((team) => team.teamSize === size) ??
		(size === null && teams.length === 1 ? teams[0] : undefined);
	if (!picked) {
		const all = teams.every((team) => team.estimated);
		return {
			estimated: all,
			picked: null,
			rows: teams.map(({ estimated, teamSize, times }) => ({
				estimated: estimated && !all,
				href: teamHref(teamSize),
				label: teamLabel(teamSize),
				times,
			})),
		};
	}
	return {
		estimated: picked.estimated,
		picked: picked.teamSize,
		rows: [
			{ label: "Whole mission", strong: true, times: picked.times },
			...picked.waves.map((times, index) => ({
				label: `Wave ${index + 1}`,
				times,
			})),
		],
	};
}

/** The slowest time for each star count; nothing while there are none. */
export function MissionStarTable({
	name,
	stars,
	team,
	teamHref,
}: {
	name: string;
	stars: MissionStars;
	/** The team size picked, `null` for any. */
	team: number | null;
	teamHref: (size: number) => Route;
}) {
	const { estimated, picked, rows } = rowsOf(stars, team, teamHref);
	if (rows.length === 0) {
		return null;
	}
	const hint =
		team === null
			? "Pick a team size for the times of each wave."
			: `No star times for ${teamLabel(team).toLowerCase()} yet. These team sizes have them:`;
	return (
		<section aria-labelledby="mission-stars">
			<MissionHeading id="mission-stars">Time needed for stars</MissionHeading>
			<p className="mb-3 text-muted-foreground text-sm">
				{picked === null ? hint : `For ${teamLabel(picked).toLowerCase()}.`}{" "}
				Finish in this time or faster; slower is 1 star. Run modifiers change
				the times.{" "}
				{estimated
					? `These times are estimated until there are ${MVM_RATING.clearsNeeded} ranked runs. `
					: null}
				<Link
					className="underline underline-offset-2"
					href={docsUrl("getting-started/levels") as Route}
				>
					How stars work
				</Link>
			</p>
			<div className="overflow-x-auto rounded-lg bg-card sm:w-fit">
				<Table className="text-[13px]">
					<caption className="sr-only">
						Time needed for each star count on {name}
					</caption>
					<TableHeader>
						<TableRow className="hover:bg-transparent">
							<TableHead className="h-8 whitespace-nowrap pr-2 pl-4 text-xs sm:pr-8">
								{picked === null ? "Team" : "Part"}
							</TableHead>
							{COUNTS.map((count) => (
								<TableHead
									className="h-8 whitespace-nowrap px-2 text-right text-xs last:pr-4 sm:px-4"
									key={count}
								>
									<Stars stars={count} />
								</TableHead>
							))}
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map(({ estimated: guess, href, label, strong, times }) => (
							<TableRow key={label}>
								<TableHead
									className={`${CELL} h-auto pl-4 text-foreground ${strong ? "font-bold" : "font-normal"}`}
									scope="row"
								>
									{href ? (
										<Link
											className="rounded-sm underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
											href={href}
										>
											{label}
										</Link>
									) : (
										label
									)}
									{guess ? (
										<span className="text-muted-foreground"> (estimated)</span>
									) : null}
								</TableHead>
								{COUNTS.map((count, index) => (
									<TableCell
										className={`${CELL} text-right tabular-nums last:pr-4 sm:px-4 ${strong ? "font-bold" : ""}`}
										key={count}
									>
										{times.length === 0 ? "-" : missionTime(times[index] ?? 0)}
									</TableCell>
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</section>
	);
}
