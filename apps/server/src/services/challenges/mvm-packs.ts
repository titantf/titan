// Machine Attacks and 30 Waves as normal challenge packs (#1482). The goals
// come from the mission catalogue the game servers report from
// (@hype/game-contract, MVM_CHALLENGE_PACKS); each goal is one step
// (`Challenge.stepKey`) and each mission one set, so they are tracked, shown
// and paid like every other challenge:
//
// - "Machine Attacks": one set per episode with its ordinary steps, done by
//   playing the episode through, and a set bonus;
// - "Machine Attacks: Hard": the same episodes' hard goals. Each pays on its
//   own (no set bonus), so they never hold the episode's bonus back;
// - "30 Waves": one set per mission, and one for the shared milestones.
//
// The `challenges-ensure-mvm-packs` job makes what is missing and hides the
// set of a mission that is out of play until the mission is back. Names, texts
// and rewards are staff's after that, like the season packs. A step counts in
// game/presentation-gamemodes/mvm-challenges.ts.
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	LawModuleModel,
	type mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import {
	type LawFilter,
	MVM_CHALLENGE_PACKS,
	type MvmChallengeDef,
	type MvmChallengeMission,
} from "@hype/game-contract";

import { missionInPlay } from "../servers/map-pools/episodes";
import { ensureModeModules, MVM_STEP } from "./mode-modules";
import { categoryId, fillCategoryBanner, rewardItems } from "./season-pack";

type Id = mongoose.Types.ObjectId;

const XP_ITEM = 2302;
const GEMS_ITEM = 2303;

/** XP of one step, paid once per player. */
export const MVM_STEP_XP = { hard: 1000, normal: 250, win: 2500 } as const;
/** Bonus for every step of a Machine Attacks episode. */
export const EPISODE_BONUS = { gems: 100, xp: 2500 } as const;
/** Bonus for every step of a 30 Waves set. */
export const WAVE30_BONUS = { gems: 500, xp: 10_000 } as const;

const EPISODE_ART = "/servers/covers/machineattacks.webp";
const WAVE30_ART = "/servers/covers/mvm.webp";

export interface MvmStep {
	description: string;
	/** `Challenge.stepKey`: pack/mission/challenge of the catalogue. */
	key: string;
	name: string;
	xp: number;
}

export interface MvmSet {
	banner: string;
	/** Paid with the last step; null: no set bonus. */
	bonus: { gems: number; xp: number } | null;
	category: string;
	description: string;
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
	banner: WAVE30_ART,
	bonus: WAVE30_BONUS,
	category: "30 Waves",
	description: `${
		id === "milestones"
			? "Goals that count on every 30 Waves mission."
			: "Goals for a 30 Waves mission. Start at wave 1: a run that skips a wave does not count as finished."
	} Everything here is worth ${bonusText(WAVE30_BONUS)} on top.`,
	key: `wave30-${id}`,
	mission,
	name: mission.name,
	steps: stepsOf("wave30", id, mission.challenges),
});

/** Every set the job keeps in place. */
export const MVM_SETS: readonly MvmSet[] = [
	...Object.entries(MVM_CHALLENGE_PACKS.ma.missions).flatMap(([id, mission]) =>
		episodeSets(id, mission)
	),
	...Object.entries(MVM_CHALLENGE_PACKS.wave30.missions).map(([id, mission]) =>
		wave30Set(id, mission)
	),
].filter((set) => set.steps.length > 0);

/** The step counts on the mission's maps only, so the game lists it there first. */
const mapsOf = (mission: MvmChallengeMission): LawFilter => ({
	maps: {
		any: mission.maps.map((pattern) => ({
			caseSensitive: false,
			match: "contains" as const,
			pattern,
		})),
	},
	v: 1,
});

interface Ids {
	gems: Id;
	module: Id;
	xp: Id;
}

async function addSteps(
	set: MvmSet,
	steps: readonly MvmStep[],
	at: { ids: Ids; now: Date; session: mongoose.ClientSession; setId: Id }
) {
	const made = await ChallengeModel.insertMany(
		steps.map((step) => ({
			authorId: null,
			description: step.description,
			filter: mapsOf(set.mission),
			lawModuleId: at.ids.module,
			name: step.name,
			points: 1,
			publishedAt: at.now,
			setId: at.setId,
			stepKey: step.key,
			unlockAt: at.now,
		})),
		{ session: at.session }
	);
	const xp = new Map(steps.map((step) => [step.key, step.xp]));
	await ChallengeRewardModel.insertMany(
		made.map((c) => ({
			challengeId: c._id,
			itemId: at.ids.xp,
			quantity: xp.get(c.stepKey ?? "") ?? MVM_STEP_XP.normal,
		})),
		{ session: at.session }
	);
}

/** The set, its steps and rewards in one go; false when another run made it. */
async function makeSet(
	set: MvmSet,
	at: { ids: Ids; live: boolean; now: Date }
): Promise<boolean> {
	await fillCategoryBanner(set);
	const category = await categoryId(set.category, set.banner);
	try {
		await withTransaction(async (session) => {
			const [made] = await ChallengeSetModel.create(
				[
					{
						authorId: null,
						categoryId: category,
						description: set.description,
						enabled: at.live,
						expiresAt: null,
						name: set.name,
						parkedAt: at.live ? null : at.now,
						publishedAt: at.now,
						rewardRequirement: set.bonus ? 0 : -1,
						seasonKey: set.key,
						unlockAt: at.now,
					},
				],
				{ session }
			);
			if (!made) {
				throw new Error("insert failed");
			}
			await addSteps(set, set.steps, { ...at, session, setId: made._id });
			if (set.bonus) {
				await ChallengeSetRewardModel.insertMany(
					[
						{ itemId: at.ids.xp, quantity: set.bonus.xp, setId: made._id },
						{ itemId: at.ids.gems, quantity: set.bonus.gems, setId: made._id },
					],
					{ session }
				);
			}
		});
		return true;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

export interface EnsureMvmResult {
	/** Steps added to sets that existed. */
	addedSteps: number;
	created: string[];
	/** Store items (legacy ids) the rewards need and this database lacks. */
	missing: string[];
	/** Sets hidden because their mission went out of play. */
	parked: string[];
	/** Sets shown again because their mission is back. */
	unparked: string[];
}

interface SetRow {
	_id: Id;
	enabled: boolean;
	parkedAt?: Date | null;
	seasonKey?: string | null;
}

/** Hides or shows a set with its mission. A set staff switched off stays off. */
async function park(
	row: SetRow,
	key: string,
	live: boolean,
	now: Date,
	out: EnsureMvmResult
) {
	if (!live && row.enabled) {
		await ChallengeSetModel.updateOne(
			{ _id: row._id, enabled: true },
			{ $set: { enabled: false, parkedAt: now } }
		);
		out.parked.push(key);
	} else if (live && row.parkedAt) {
		await ChallengeSetModel.updateOne(
			{ _id: row._id },
			{ $set: { enabled: true, parkedAt: null } }
		);
		out.unparked.push(key);
	}
}

async function itemIds(): Promise<Omit<Ids, "module"> | string[]> {
	const found = await rewardItems([
		{ itemLegacyId: XP_ITEM, quantity: 1 },
		{ itemLegacyId: GEMS_ITEM, quantity: 1 },
	]);
	if ("missing" in found) {
		return found.missing;
	}
	const [xp, gems] = found.items;
	return xp?.itemId && gems?.itemId
		? { gems: gems.itemId, xp: xp.itemId }
		: [String(XP_ITEM), String(GEMS_ITEM)];
}

/**
 * Makes the sets and steps that are missing, and hides or shows each set with
 * its mission. Safe to run at any time and from two servers at once: the set
 * and step keys are unique.
 */
export async function ensureMvmPacks(
	now = new Date(),
	inPlay: (mission: MvmChallengeMission) => boolean = missionInPlay
): Promise<EnsureMvmResult> {
	const out: EnsureMvmResult = {
		addedSteps: 0,
		created: [],
		missing: [],
		parked: [],
		unparked: [],
	};
	await ensureModeModules();
	const module = await LawModuleModel.findOne(
		{ code: MVM_STEP },
		{ _id: 1 }
	).lean();
	const items = await itemIds();
	if (Array.isArray(items) || !module) {
		out.missing = Array.isArray(items) ? items : [MVM_STEP];
		return out;
	}
	const ids: Ids = { ...items, module: module._id };
	const keys = MVM_SETS.map((s) => s.key);
	const rows = await ChallengeSetModel.find(
		{ seasonKey: { $in: keys } },
		{ enabled: 1, parkedAt: 1, seasonKey: 1 }
	).lean<SetRow[]>();
	const byKey = new Map(rows.map((r) => [r.seasonKey, r]));
	const have = new Set(
		await ChallengeModel.distinct("stepKey", { stepKey: { $gt: "" } })
	);
	for (const set of MVM_SETS) {
		const live = inPlay(set.mission);
		const row = byKey.get(set.key);
		if (!row) {
			// biome-ignore lint/performance/noAwaitInLoops: sets are made one at a time
			if (await makeSet(set, { ids, live, now })) {
				out.created.push(set.key);
			}
			continue;
		}
		const added = set.steps.filter((step) => !have.has(step.key));
		if (added.length > 0) {
			await withTransaction((session) =>
				addSteps(set, added, { ids, now, session, setId: row._id })
			);
			out.addedSteps += added.length;
		}
		await park(row, set.key, live, now, out);
	}
	return out;
}
