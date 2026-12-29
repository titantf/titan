import type { InterestedState } from "@hype/contracts/interested";
import { missionDifficulty } from "@hype/contracts/mission-difficulty";
import type { MissionRunDetail } from "@hype/contracts/mission-runs";
import Link from "next/link";

import { CopyButton } from "@/components/core/copy-button";
import { ChallengeNowButton } from "@/components/servers/challenge-now/challenge-button";
import { WantBlock } from "@/components/servers/interested/want-later";
import { MapPicture } from "@/components/servers/map-picture";
import { mapHref, prettyMap } from "@/components/servers/rotation-model";
import { BackLink } from "@/components/site/back-link";
import { PageHeader } from "@/components/site/page-header";
import { absoluteUrl } from "@/lib/seo";

import { MissionHeading } from "./mission-heading";
import { RunFacts } from "./mission-run-facts";
import { RunNotes } from "./mission-run-notes";
import { RunPlayers, RunWaveList } from "./mission-run-waves";
import { missionRunHref, unrankedText } from "./mission-runs";
import { MissionServers } from "./mission-servers";
import { missionTimesHref } from "./mission-times";
import { missionTitle } from "./mission-title";

const LINK = "underline underline-offset-2";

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
export function MissionRun({
	cover,
	run,
	want,
}: {
	/** The map's picture, sent with the page; without it the browser asks. */
	cover?: string;
	run: MissionRunDetail;
	/** Who wants to beat it; without it the browser asks. */
	want?: InterestedState;
}) {
	const { mission, mode, status, tries } = run;
	const why = unrankedText(run);
	const missing = missingText(run);
	const difficulty = missionDifficulty(mission);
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
					cover={cover}
					first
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
								{difficulty ? `, ${difficulty}` : ""}.{" "}
								{status === "older"
									? "It is from before the ranked rules: the time is the whole run, breaks and lost tries included."
									: "The time is the won waves added up; breaks and lost tries do not count."}
							</>
						}
						title={missionTitle(mission.name)}
					/>
				</div>
			</div>
			<WantBlock
				className="mb-4"
				initial={want}
				target={{ kind: "record", map: mission.map, mission: mission.id }}
			/>
			<div className="space-y-8">
				<div className="space-y-2">
					<RunFacts run={run} />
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
