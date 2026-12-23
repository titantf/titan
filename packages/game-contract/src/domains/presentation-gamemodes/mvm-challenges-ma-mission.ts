// What every Machine Attacks episode of the challenge catalogue is built with
// (./mvm-challenges-ma.ts and ./mvm-challenges-ma-late.ts).
import type { MvmChallengeDef, MvmChallengeMission } from "./mvm-challenges";

export const CLEAN_SWEEP = {
	desc: "Finish the map without losing a wave.",
	name: "Clean Sweep",
} as const;
export const UNTOUCHABLE = {
	desc: "Finish the map with no RED deaths.",
	name: "Untouchable",
} as const;

type Defs = Readonly<Record<string, MvmChallengeDef>>;

export const ma = (
	ep: string,
	name: string,
	normal: Defs,
	hard: Defs
): MvmChallengeMission => ({
	challenges: {
		...Object.fromEntries(
			Object.entries(normal).map(([id, def]) => [id, { ...def, normal: true }])
		),
		...hard,
	},
	maps: [`mvm_ma_${ep}_`],
	name,
});
