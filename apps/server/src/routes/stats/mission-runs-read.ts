// Reads the finished MvM runs for the routes that list them: the public list
// (./mission-times.ts) and the one of a profile (../social/profiles.ts).
import type { PlayerRef } from "@hype/contracts/stats";
import type { z } from "zod";

import { missionRunList } from "../../services/stats/mission-runs";
import type { missionRunsQuery } from "./mission-run-schemas";
import { onOff } from "./mission-schemas";
import { withNameTags } from "./shared";

/** Tag chips and marks, once per player card (a card is shared by its rows). */
export const withTeamTags = (players: PlayerRef[]) =>
	withNameTags(players.map((player) => ({ player })));

/** Checks nobody's privacy: the route does. */
export const readMissionRuns = ({
	best,
	invalid,
	...wanted
}: z.output<typeof missionRunsQuery>) =>
	missionRunList(
		{ ...wanted, best: onOff(best), invalid: onOff(invalid) },
		withTeamTags
	);
