// Every contract the code brings, as one list: the text a player reads, the
// law code and the rule the game gets (titantf/titan#1747). A new pool goes in
// here, and contract-fit.test.ts checks it. Not in here: the daily contracts
// and packs that only live in the database, team contracts
// (contract-modes.test.ts) and contracts players make (the website refuses a
// goal their mode can't count, services/player-contracts/law.ts).
import { AOT_MODE_PACKS } from "../../apps/server/src/services/challenges/aot-mode-packs";
import { AOT_STEPS } from "../../apps/server/src/services/challenges/aot-packs";
import { COMMUNITY_GOALS } from "../../apps/server/src/services/challenges/community-pool";
import { MODE_PACKS } from "../../apps/server/src/services/challenges/mode-packs-data";
import { MVM_SETS } from "../../apps/server/src/services/challenges/mvm-packs-data";
import { SEASON_PACKS } from "../../apps/server/src/services/challenges/season-pack";
import { SPECIAL_ROBOT_PACK } from "../../apps/server/src/services/challenges/title-packs-data";
import { HALLOWEEN_JOBS } from "../../apps/server/src/services/game/challenges-contracts/halloween-contracts";
import {
	GUILD_JOBS,
	POOL_JOBS,
} from "../../apps/server/src/services/game/challenges-contracts/job-pool/index";
import { filterOf } from "../../apps/server/src/services/game/challenges-contracts/law";
import { RANK_CONTRACTS } from "../../apps/server/src/services/game/challenges-contracts/rank-contracts-data";
import { SIDE_CONTRACTS } from "../../apps/server/src/services/game/challenges-contracts/side-contracts-data";
import type { CheckedTask } from "./law-check";

export interface PoolTask extends CheckedTask {
	/** Pool and contract, to find it back. */
	from: string;
}

interface JobTask {
	description: string;
	map?: string;
	module: string;
	parameters?: string;
}

const jobs = (
	pool: string,
	list: readonly { name: string; tasks: readonly JobTask[] }[]
): PoolTask[] =>
	list.flatMap(({ name, tasks }) =>
		tasks.map(({ description, map, module, parameters }) => ({
			filter: filterOf({ map, parameters }),
			from: `${pool}: ${name}`,
			module,
			text: description,
		}))
	);

export const POOL_TASKS: readonly PoolTask[] = [
	...jobs("Job Market", POOL_JOBS),
	...jobs("Guild contracts", GUILD_JOBS),
	...jobs("Side jobs", SIDE_CONTRACTS),
	...jobs("Rank contracts", RANK_CONTRACTS),
	...jobs(
		"Halloween jobs",
		HALLOWEEN_JOBS.map(({ name, task }) => ({ name, tasks: [task] }))
	),
	// Season, weekly, spell, Slender Fortress and New Year packs.
	...SEASON_PACKS.flatMap((pack) =>
		pack.challenges.map((c) => ({
			filter: filterOf({ filter: c.filter ?? { v: 1 } }),
			from: `${pack.name}: ${c.name}`,
			module: c.module,
			text: `${c.name}. ${c.description}`,
		}))
	),
	...Object.entries(AOT_STEPS).flatMap(([pack, steps]) =>
		steps.map(({ code, filter, name }) => ({
			filter: filterOf({ filter }),
			from: `Attack on Teufort ${pack}: ${name}`,
			module: code,
			text: name,
		}))
	),
	...AOT_MODE_PACKS.flatMap((pack) =>
		pack.steps.map((step) => ({
			filter: filterOf({ filter: step.filter }),
			from: `Attack on Teufort ${pack.name}: ${step.name}`,
			module: step.code,
			text: `${step.name}. ${step.description}`,
		}))
	),
	...SPECIAL_ROBOT_PACK.steps.map((step) => ({
		filter: filterOf({ filter: { v: 1 } }),
		from: `${SPECIAL_ROBOT_PACK.name}: ${step.name}`,
		module: step.module,
		text: `${step.name}. ${step.description}`,
	})),
	...MODE_PACKS.flatMap((pack) =>
		pack.steps.map((step) => ({
			filter: filterOf({ filter: step.filter }),
			from: `${pack.name}: ${step.name}`,
			module: step.module,
			text: `${step.name}. ${step.description}`,
		}))
	),
	...COMMUNITY_GOALS.map(({ filter, module, name }) => ({
		filter: filterOf({ filter }),
		from: `Community goal: ${name}`,
		module,
		text: name,
	})),
];

/**
 * Steps of the Machine Attacks episodes, the 30 Waves sets and Hellburg. The
 * mission itself counts them on the server (`mvm.challenge.complete`), so they
 * have no law code of titan-law: only their map and their text are checked.
 */
export const MVM_STEPS = MVM_SETS.flatMap((set) =>
	set.steps.map((step) => ({
		from: `${set.name}: ${step.name}`,
		maps: set.mission.maps,
		text: `${step.name}. ${step.description}`,
	}))
);
