// A list of two maps for the tests of the MvM missions (#4160).
import type { MissionBookTotals } from "@hype/contracts/mission-book";
import type {
	MissionList,
	MissionListItem,
	MissionListOwn,
} from "@hype/contracts/mission-list";

const TOTALS: MissionBookTotals = {
	fiveStars: { done: 0, of: 2 },
	mapChests: { done: 0, of: 1 },
	missions: { done: 1, of: 2 },
	starChests: { done: 2, of: 8 },
};

export const missionItem = (
	over: Partial<MissionListItem> = {}
): MissionListItem => ({
	id: "mvm_decoy_doom",
	map: "mvm_decoy",
	name: "Disk Deletion",
	runs: 12,
	tier: "advanced",
	waves: 7,
	...over,
});

const RECORD: MissionListItem["record"] = {
	at: "2026-12-20T10:00:00.000Z",
	extended: false,
	seconds: 700,
	stars: 4,
	x1000: false,
};

const OWN: MissionListOwn = {
	extraFinished: 0,
	owner: { avatar: "", isOwner: true, name: "Ada", steamId: "1" },
	totals: TOTALS,
};

/** Decoy with a record, Coal Town without; `own` adds a player's progress. */
export function missionList({
	grouped = true,
	own = false,
}: {
	grouped?: boolean;
	own?: boolean;
} = {}): MissionList {
	const decoy = missionItem({
		record: RECORD,
		...(own
			? { mine: { finished: true, paid: [2, 3], payable: 3, stars: 3 } }
			: {}),
	});
	const coaltown = missionItem({
		id: "mvm_coaltown",
		map: "mvm_coaltown",
		name: "Crash Course",
		runs: 0,
		tier: "normal",
	});
	const maps = [decoy, coaltown].map(({ map }) => ({
		chest: own ? { earned: false, left: 1 } : null,
		map,
		...(own ? { totals: TOTALS } : {}),
	}));
	return {
		facets: {
			live: [{ count: 1, value: "1" }],
			map: [
				{ count: 1, value: "mvm_coaltown" },
				{ count: 1, value: "mvm_decoy" },
			],
			mode: [{ count: 1, value: "normal" }],
			records: [
				{ count: 1, value: "with" },
				{ count: 1, value: "without" },
			],
			tier: [
				{ count: 1, value: "normal" },
				{ count: 1, value: "advanced" },
			],
			waves: [{ count: 2, value: "7" }],
			yours: own ? [{ count: 1, value: "unfinished" }] : [],
		},
		items: [decoy, coaltown],
		maps: grouped ? maps : [],
		own: own ? OWN : null,
		page: 1,
		pages: 1,
		total: 2,
	};
}
