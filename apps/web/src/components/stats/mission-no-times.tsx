import type { MissionTimeMission } from "@hype/contracts/mission-times";
import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";

import { bestTime, missionTimesHref } from "./mission-times";

/**
 * Instead of the fastest teams when nobody has a time with these choices. They
 * can come from the mission looked at before, so it leads to the mission's own
 * times when it has any.
 */
export function NoTimes({
	children,
	invalid,
	mission,
}: {
	children: ReactNode;
	/** The runs that do not count are asked for too: they stay. */
	invalid: boolean;
	mission: MissionTimeMission;
}) {
	const best = bestTime(mission);
	if (best === null) {
		return children;
	}
	return (
		<>
			<p>{children}</p>
			<p>The best time on this mission is {best}.</p>
			<Link
				className={buttonVariants({ className: "mt-3", variant: "outline" })}
				href={missionTimesHref(mission.id, { invalid })}
			>
				Show the best times
			</Link>
		</>
	);
}
