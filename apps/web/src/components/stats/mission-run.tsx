import type { MissionRunDetail } from "@hype/contracts/mission-runs";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CopyButton } from "@/components/core/copy-button";
import { ChallengeNowButton } from "@/components/servers/challenge-now/challenge-button";
import { WantBlock } from "@/components/servers/interested/want-later";
import { MapPicture } from "@/components/servers/map-picture";
import { mapHref, prettyMap } from "@/components/servers/rotation-model";
import { serverHref } from "@/components/servers/utils";
import { BackLink } from "@/components/site/back-link";
import { PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";
import { absoluteUrl } from "@/lib/seo";

import { MissionHeading } from "./mission-heading";
import { RunNotes } from "./mission-run-notes";
import { RunPlayers, RunWaveList } from "./mission-run-waves";
import { missionRunHref, modeLabel, unrankedText } from "./mission-runs";
import { MissionServers } from "./mission-servers";
import { Stars } from "./mission-team";
import { missionTime, missionTimesHref, teamLabel } from "./mission-times";

const LINK = "underline underline-offset-2";

function Fact({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="min-w-0 bg-card px-4 py-3">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="break-words font-semibold tabular-nums">{children}</dd>
		</div>
	);
}

/** The run in short. What was not saved with it has no field. */
function Facts({ run }: { run: MissionRunDetail }) {
	const { creditGrade, lostTries, seconds, server, stars, tries, waves } = run;
	return (
		<dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/60 sm:grid-cols-4">
			{seconds === null ? null : (
				<Fact label={run.status === "older" ? "Whole run" : "Time"}>
					{missionTime(seconds, run.exact)}
				</Fact>
			)}
			<Fact label="Finished">
				<RelativeTime date={run.completedAt} withTitle />
			</Fact>
			{server ? (
				<Fact label="Server">
					{server.id ? (
						<Link
							className={LINK}
							href={serverHref({ serverId: server.id }) as Route}
						>
							{server.name}
						</Link>
					) : (
						server.name
					)}
				</Fact>
			) : null}
			<Fact label="Mode">{modeLabel(run.mode)}</Fact>
			<Fact label="Team">{teamLabel(run.teamSize)}</Fact>
			{waves === undefined ? null : (
				<Fact label="Waves">{countLabel(waves, "wave")}</Fact>
			)}
			{tries.length > 0 ? <Fact label="Lost tries">{lostTries}</Fact> : null}
			{stars === undefined ? null : (
				<Fact label="Stars">
					<Stars stars={stars} />
				</Fact>
			)}
			{creditGrade === undefined ? null : (
				<Fact label="Credits">{creditGrade}</Fact>
			)}
		</dl>
	);
}

/** What this run was saved without, in words; `null` when nothing is missing. */
function missingText({ players, stats, tries }: MissionRunDetail) {
	if (tries.length === 0) {
		return "The waves of this run were not saved, so there is no more to show.";
	}
	const without = [
		stats.length > 0 ? null : "what the players did",
		players.some((player) => player.classes) ? null : "their classes",
	].filter(Boolean);
	return without.length > 0
		? `This run was saved without ${without.join(" and ")}.`
		: null;
}

/** One finished run with everything that was saved about it. */
export function MissionRun({ run }: { run: MissionRunDetail }) {
	const { mission, mode, status, tries } = run;
	const why = unrankedText(run);
	const missing = missingText(run);
	return (
		<>
			<BackLink
				href={missionTimesHref(mission.id, {
					extended: mode.endsWith("extended"),
					x1000: mode.startsWith("x1000"),
				})}
			>
				{mission.name} records
			</BackLink>
			<div className="flex flex-col gap-x-5 sm:flex-row">
				<MapPicture
					className="mb-4 aspect-[16/10] w-full rounded-xl sm:w-56"
					map={mission.map}
				/>
				<div className="min-w-0 flex-1">
					<PageHeader
						actions={
							<>
								<ChallengeNowButton
									map={mission.map}
									mission={mission.id}
									title={mission.name}
								/>
								<CopyButton
									label="Copy the link to this run"
									size="icon"
									value={absoluteUrl(missionRunHref(run.id))}
									variant="outline"
								/>
							</>
						}
						className="sm:items-start"
						description={
							<>
								A run on{" "}
								<Link
									className={`font-medium text-foreground ${LINK}`}
									href={mapHref(mission.map)}
								>
									{prettyMap(mission.map)}
								</Link>
								{mission.tier === "other"
									? ""
									: `, ${MISSION_TIER_LABELS[mission.tier]}`}
								.{" "}
								{status === "older"
									? "It is from before the ranked rules: the time is the whole run, breaks and lost tries included."
									: "The time is the won waves added up; breaks and lost tries do not count."}
							</>
						}
						title={mission.name}
					/>
				</div>
			</div>
			<WantBlock
				className="mb-4"
				target={{ kind: "record", map: mission.map, mission: mission.id }}
			/>
			<div className="space-y-8">
				<div className="space-y-2">
					<Facts run={run} />
					{status === "unranked" ? (
						<p className="text-muted-foreground text-sm">{why}</p>
					) : null}
					{/* The other runs are on no board, so staff cannot mark them. */}
					{status === "ranked" || status === "invalid" ? (
						<RunNotes run={run} x1000={mode.startsWith("x1000")} />
					) : null}
				</div>
				<section aria-labelledby="run-players">
					<MissionHeading id="run-players">Players</MissionHeading>
					<RunPlayers run={run} />
					{missing ? (
						<p className="mt-3 text-muted-foreground text-sm">{missing}</p>
					) : null}
				</section>
				{tries.length > 0 ? (
					<section aria-labelledby="run-waves">
						<MissionHeading id="run-waves">Waves</MissionHeading>
						<RunWaveList run={run} />
					</section>
				) : null}
				<MissionServers map={mission.map} />
			</div>
		</>
	);
}
