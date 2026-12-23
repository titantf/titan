// The job pool (#853): the jobs that take turns on the board
// (services/progression/contract-rotation.ts), and the guild contracts, which
// only guilds see (services/guilds/contracts.ts). ./seed.ts writes them once.

import { DEMOMAN_JOBS, ENGINEER_JOBS, HEAVY_JOBS } from "./class-jobs-defense";
import { PYRO_JOBS, SCOUT_JOBS, SOLDIER_JOBS } from "./class-jobs-offense";
import { MEDIC_JOBS, SNIPER_JOBS, SPY_JOBS } from "./class-jobs-support";
import { MACHINE_ATTACKS_JOBS } from "./machine-attacks-jobs";
import {
	ALL_ROUND_JOBS,
	OBJECTIVE_JOBS,
	ORANGE_JOBS,
	SUPPORT_JOBS,
} from "./mode-jobs";
import { MVM_JOBS } from "./mvm-jobs";
import type { JobSeed } from "./seed-kit";

export const POOL_JOBS: readonly JobSeed[] = [
	...SCOUT_JOBS,
	...SOLDIER_JOBS,
	...PYRO_JOBS,
	...DEMOMAN_JOBS,
	...HEAVY_JOBS,
	...ENGINEER_JOBS,
	...MEDIC_JOBS,
	...SNIPER_JOBS,
	...SPY_JOBS,
	...OBJECTIVE_JOBS,
	...ORANGE_JOBS,
	...ALL_ROUND_JOBS,
	...SUPPORT_JOBS,
	...MVM_JOBS,
	...MACHINE_ATTACKS_JOBS,
];

export { GUILD_JOBS } from "./guild-jobs";
