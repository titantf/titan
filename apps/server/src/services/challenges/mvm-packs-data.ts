// The challenge packs of the MvM missions (#1482): which sets there are, what
// is in them and what they pay. ./mvm-packs.ts makes them. The goals come from
// the mission catalogue (@hype/game-contract, MVM_CHALLENGE_PACKS); each goal
// is one step (`Challenge.stepKey`):
//
// - "Machine Attacks": one set per episode with its ordinary steps, done by
//   playing the episode through, and a set bonus;
// - "Machine Attacks: Hard": the same episodes' hard goals. Each pays on its
//   own (no set bonus), so they never hold the episode's bonus back;
// - "30 Waves": one set per mission, and one for the shared milestones;
// - "Hellburg" (#1856): one set, with a title in its bonus.
//
// Data only: scripts/game/contract-pools.ts reads it without the website's
// settings or database.
import {
	MVM_CHALLENGE_PACKS,
	type MvmChallengeDef,
	type MvmChallengeMission,
} from "@hype/game-contract";

import type { TitleDefinitionInput } from "../titles/grants";

/** XP of one step, paid once per player. */
export const MVM_STEP_XP = { hard: 1000, normal: 250, win: 2500 } as const;
/** Bonus for every step of a Machine Attacks episode. */
export const EPISODE_BONUS = { gems: 100, xp: 2500 } as const;
/** Bonus for every step of a 30 Waves set. */
export const WAVE30_BONUS = { gems: 500, xp: 10_000 } as const;
/** Bonus for every step of the Hellburg pack, with its title (#1715). */
export const HELLBURG_BONUS = {
	gems: 500,
	title: { color: "#FF6A2B", key: "event.hellburg", text: "Hellwalker" },
	xp: 10_000,
} as const satisfies MvmSetBonus;

const EPISODE_ART = "/servers/covers/machineattacks.webp";
/** 30 Waves. */
const MVM_ART = "/servers/covers/mvm.webp";
const HELLBURG_ART = "/art/challenges/hellburg.webp";

export interface MvmStep {
	description: string;
	/** `Challenge.stepKey`: pack/mission/challenge of the catalogue. */
	key: string;
	name: string;
	xp: number;
}

export interface MvmSetBonus {
	gems: number;
	/** A title too, once per player. */
	title?: TitleDefinitionInput;
	xp: number;
}

export interface MvmSet {
	banner: string;
	/** Paid with the last step; null: no set bonus. */
	bonus: MvmSetBonus | null;
	category: string;
	description: string;
	/** The pack's own picture, set while staff chose none. */
	image?: string;
	/** `ChallengeSet.seasonKey`. */
	key: string;
	mission: MvmChallengeMission;
	name: string;
	steps: MvmStep[];
}

/** The step's key, as `mvm.challenge.complete` names the goal. */
export const mvmStepKey = (goal: {
	challenge: string;
	mission: string;
	pack: string;
}): string => `${goal.pack}/${goal.mission}/${goal.challenge}`;

function stepXp(def: MvmChallengeDef): number {
	if (def.normal) {
		return MVM_STEP_XP.normal;
	}
	return def.win || def.auto ? MVM_STEP_XP.win : MVM_STEP_XP.hard;
}

const stepsOf = (
	pack: string,
	mission: string,
	challenges: MvmChallengeMission["challenges"],
	keep: (def: MvmChallengeDef) => boolean = () => true
): MvmStep[] =>
	Object.entries(challenges)
		.filter(([, def]) => keep(def))
		.map(([challenge, def]) => ({
			description: def.desc,
			key: mvmStepKey({ challenge, mission, pack }),
			name: def.name,
			xp: stepXp(def),
		}));

const amount = (n: number) => n.toLocaleString("en-US");
const bonusText = (bonus: { gems: number; xp: number }) =>
	`${amount(bonus.xp)} XP and ${amount(bonus.gems)} Gems`;

function episodeSets(id: string, mission: MvmChallengeMission): MvmSet[] {
	const episode = `Ep ${id.slice("ep".length)}`;
	return [
		{
			banner: EPISODE_ART,
			bonus: EPISODE_BONUS,
			category: "Machine Attacks",
			description: `Play Machine Attacks ${episode} through on an MvM server. Everything here is worth ${bonusText(EPISODE_BONUS)} on top.`,
			key: `ma-${id}`,
			mission,
			name: `${episode}: ${mission.name}`,
			steps: stepsOf("ma", id, mission.challenges, (d) => Boolean(d.normal)),
		},
		{
			banner: EPISODE_ART,
			bonus: null,
			category: "Machine Attacks: Hard",
			description: `Hard goals for Machine Attacks ${episode}. Each one pays by itself, and you don't need them for the episode's own bonus.`,
			key: `ma-${id}-hard`,
			mission,
			name: `${episode} Hard: ${mission.name}`,
			steps: stepsOf("ma", id, mission.challenges, (d) => !d.normal),
		},
	];
}

const wave30Set = (id: string, mission: MvmChallengeMission): MvmSet => ({
	banner: MVM_ART,
	bonus: WAVE30_BONUS,
	category: "30 Waves",
	description: `${
		id === "milestones"
			? "Goals that count on every 30 Waves mission."
			: "Goals for a 30 Waves mission. Start at wave 1: a run that skips a wave does not count as finished."
	} Everything here is worth ${bonusText(WAVE30_BONUS)} on top.`,
	image: `/art/challenges/wave30/${id}.webp`,
	key: `wave30-${id}`,
	mission,
	name: mission.name,
	steps: stepsOf("wave30", id, mission.challenges),
});

const hellburgSet = (id: string, mission: MvmChallengeMission): MvmSet => ({
	banner: HELLBURG_ART,
	bonus: HELLBURG_BONUS,
	category: "Hellburg",
	description: `Goals for Hellburg, an MvM mission of one long wave. Everything here is worth ${bonusText(HELLBURG_BONUS)} on top, and the title ${HELLBURG_BONUS.title.text}.`,
	image: HELLBURG_ART,
	key: `hellburg-${id}`,
	mission,
	name: mission.name,
	steps: stepsOf("hellburg", id, mission.challenges),
});

/** Every set the job keeps in place. */
export const MVM_SETS: readonly MvmSet[] = [
	...Object.entries(MVM_CHALLENGE_PACKS.ma.missions).flatMap(([id, mission]) =>
		episodeSets(id, mission)
	),
	...Object.entries(MVM_CHALLENGE_PACKS.wave30.missions).map(([id, mission]) =>
		wave30Set(id, mission)
	),
	...Object.entries(MVM_CHALLENGE_PACKS.hellburg.missions).map(
		([id, mission]) => hellburgSet(id, mission)
	),
].filter((set) => set.steps.length > 0);

/** The steps of one mission: the milestones count on many. */
const MISSION_STEPS = new Set(
	MVM_SETS.filter((set) => set.key !== "wave30-milestones").flatMap((set) =>
		set.steps.map((step) => step.key)
	)
);

/** The step belongs to one mission, which gives its set its name (#3760). */
export const ofOneMission = (stepKey: string | null | undefined): boolean =>
	MISSION_STEPS.has(stepKey ?? "");
