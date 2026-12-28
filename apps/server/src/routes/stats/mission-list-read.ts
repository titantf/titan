// Reads the list of MvM missions for the routes that have it: the public one
// (./mission-times.ts) and the one of a player (../social/profile-mission-list.ts).
import type { z } from "zod";

import { missionList } from "../../services/stats/mission-list";
import type { playerMissionListQuery } from "./mission-list-schemas";
import { onOff } from "./mission-schemas";

/** Checks nobody's privacy: the route does. */
export const readMissionList = (
	{ live, ...wanted }: z.output<typeof playerMissionListQuery>,
	steamId?: string
) => missionList({ ...wanted, live: onOff(live) }, steamId);
