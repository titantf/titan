// What the Runs tab of a profile (#1983) is narrowed to, kept for the next
// visit, and what it asks the API.
import type {
	MissionClass,
	MissionRunMode,
} from "@hype/contracts/mission-runs";
import type { MissionTier } from "@hype/contracts/staff-map-pools";
import {
	defineList,
	flag,
	type ListMemory,
	oneOf,
	word,
} from "@hype/ui/lib/list-memory";

import {
	CLASS_OPTIONS,
	MODE_OPTIONS,
	missionRunsQuery,
	TIER_OPTIONS,
} from "@/components/stats/mission-runs";

/** "" is no choice. */
export interface ProfileRunsView {
	/** Only the player's fastest ranked run of each mission and mode. */
	best: boolean;
	class: MissionClass | "";
	/** The runs that do not count too. */
	invalid: boolean;
	map: string;
	mode: MissionRunMode | "";
	tier: MissionTier | "";
}

const MAP_NAME = /^[\w.-]{1,100}$/;

const choice = <V extends string>(options: readonly { value: V }[]) =>
	oneOf<V | "">(["", ...options.map(({ value }) => value)], "");

export const PROFILE_RUNS: ListMemory<ProfileRunsView> =
	defineList<ProfileRunsView>("profile-runs", {
		best: flag(),
		class: choice(CLASS_OPTIONS),
		invalid: flag(),
		map: word((map) => MAP_NAME.test(map)),
		mode: choice(MODE_OPTIONS),
		tier: choice(TIER_OPTIONS),
	});

/** The choices of the runs of one player. */
export const profileRunsQuery = ({
	best,
	...view
}: ProfileRunsView): Record<string, string> => ({
	...missionRunsQuery(view),
	...(best ? { best: "1" } : {}),
});
