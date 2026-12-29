import type { MissionTimeMission } from "@hype/contracts/mission-times";
import { buttonVariants } from "@hype/ui/components/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { mapThenMission } from "./mission-name";
import { missionSteps } from "./mission-runs";
import { LinkSelect } from "./mission-select";
import { bestTime, missionTimesHref } from "./mission-times";

function Step({
	children,
	label,
	mission,
}: {
	children: ReactNode;
	label: string;
	mission: MissionTimeMission | null;
}) {
	if (!mission) {
		return null;
	}
	const name = `${label}, ${mapThenMission(mission)}`;
	return (
		<Link
			aria-label={name}
			className={buttonVariants({ size: "icon", variant: "outline" })}
			href={missionTimesHref(mission.id)}
			title={name}
		>
			{children}
		</Link>
	);
}

/**
 * From one mission to another without going back: the one before, a list to
 * jump, the one after. Missions of this map and all that have a time.
 */
export function MissionStepper({
	mission,
	missions,
	timed,
}: {
	mission: MissionTimeMission;
	/** Every mission of the same map. */
	missions: MissionTimeMission[];
	timed: MissionTimeMission[];
}) {
	const { list, next, previous } = missionSteps(mission, missions, timed);
	if (list.length < 2) {
		return null;
	}
	return (
		<nav aria-label="Missions" className="mb-4 flex items-center gap-2">
			<Step label="Previous mission" mission={previous}>
				<ChevronLeftIcon aria-hidden className="size-4" />
			</Step>
			<div className="min-w-0 flex-1 sm:flex-none">
				<LinkSelect
					// Beside the arrows there is room for the whole name.
					className="w-full sm:w-auto sm:max-w-lg"
					label="Go to a mission"
					options={list.map((other) => {
						const best = bestTime(other);
						const name = mapThenMission(other);
						return {
							label: best ? `${name}, ${best}` : name,
							value: missionTimesHref(other.id),
						};
					})}
					value={missionTimesHref(mission.id)}
				/>
			</div>
			<Step label="Next mission" mission={next}>
				<ChevronRightIcon aria-hidden className="size-4" />
			</Step>
		</nav>
	);
}
