import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getFeatureSwitches } from "@/lib/feature-switches";

/** Where the board sends visitors while nobody has a ranked time. */
const OFF_TARGET = "/leaderboards";

/**
 * The mission times board once a ranked time exists (the API's `missionTimes`
 * switch); a 307 to the leaderboards until then, so nobody lands on boards
 * that are all empty. Temporary on purpose: the same link opens the board
 * after the first ranked run.
 */
export default async function MissionTimesLayout({
	children,
}: {
	children: ReactNode;
}) {
	if (!(await getFeatureSwitches()).missionTimes) {
		redirect(OFF_TARGET);
	}
	return children;
}
