// Attack on Teufort packs of the modes whose maps came into the MvM rotation
// later (titantf/titan#1626): Arena, Player Destruction and Payload Race. The
// old site had none, so the `challenges-ensure-aot-packs` job makes each one
// once, in the category and with the pack bonus of the King of the Hill pack.
//
// Names, texts, rewards and the switch are staff's after that. A pack belongs
// here only while maps of its mode are in game/server/rotations/mvm.txt.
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
import type { LawFilter, LawTargetFilter } from "@hype/game-contract";

import {
	AOT_STEP_XP,
	AOT_UNLOCK_AT,
	GAMEMODES,
	HURT_ROBOT,
	imageOf,
	PACKS,
	ROBOT,
	XP_ITEM,
} from "./aot-packs";
import { rewardItems } from "./pack-rewards";

type Id = mongoose.Types.ObjectId;

export interface AotModeStep {
	/** Law module code. */
	code: string;
	description: string;
	filter: LawFilter;
	/** `Challenge.stepKey`: "aot/arena/kill". */
	key: string;
	name: string;
	points: number;
}

export interface AotModePack {
	description: string;
	/** Its picture is `/art/challenges/aot/<id>.webp`. */
	id: string;
	/** `ChallengeSet.seasonKey`. */
	key: string;
	/** How the names of its maps start. */
	mapPrefix: string;
	name: string;
	steps: AotModeStep[];
}

/** One goal: `[key, name, text, law code, goal, target]`. */
type GoalRow = [string, string, string, string, number, LawTargetFilter?];

/** The goals of the packs that came from the old site, and assists. */
const GOALS: GoalRow[] = [
	["kill", "Eliminate Robots", "Eliminate 300 robots", "kill", 300, ROBOT],
	[
		"giant-kill",
		"Eliminate Giant Robots",
		"Eliminate 20 giant robots",
		"kill",
		20,
		{ ...ROBOT, giant: true },
	],
	[
		"assist",
		"Assist Robot Eliminations",
		"Assist in 100 robot eliminations",
		"assist",
		100,
		ROBOT,
	],
	[
		"damage",
		"Damage Robots",
		"Deal 50,000 damage to robots",
		"damage",
		50_000,
		HURT_ROBOT,
	],
	[
		"giant-damage",
		"Damage Giant Robots",
		"Deal 25,000 damage to giant robots",
		"damage",
		25_000,
		{ ...HURT_ROBOT, giant: true },
	],
	["waves", "Win Waves", "Win 10 waves", "win_wave", 10],
	[
		"missions",
		"Complete Missions",
		"Complete 2 missions",
		"complete_mission",
		2,
	],
];

const modePack = (
	id: string,
	name: string,
	mapPrefix: string
): AotModePack => ({
	description: `Fight the robots on the ${name} maps of Attack on Teufort.`,
	id,
	key: `aot-${id}`,
	mapPrefix,
	name,
	steps: GOALS.map(([key, goal, text, code, points, target]) => ({
		code,
		description: `${text} on the ${name} maps of Attack on Teufort.`,
		filter: {
			gamemodes: GAMEMODES,
			maps: {
				any: [{ caseSensitive: false, match: "contains", pattern: mapPrefix }],
			},
			...(target ? { target } : {}),
			v: 1,
		},
		key: `aot/${id}/${key}`,
		name: `${goal} in ${name}`,
		points,
	})),
});

export const AOT_MODE_PACKS: readonly AotModePack[] = [
	modePack("arena", "Arena", "arena_"),
	modePack("player-destruction", "Player Destruction", "pd_"),
	modePack("payload-race", "Payload Race", "plr_"),
];

export interface EnsureAotModePacksResult {
	/** Keys of the packs that were made. */
	created: string[];
	/** Law codes or store items (legacy ids) this database lacks. */
	missing: string[];
}

interface MakeAt {
	bonus: readonly { itemId: Id; quantity: number }[];
	like: { categoryId: Id; rewardRequirement?: number | null };
	modules: ReadonlyMap<string, Id>;
	xp: Id;
}

/** The pack, its steps and rewards in one go; false when another run made it. */
async function makePack(pack: AotModePack, at: MakeAt): Promise<boolean> {
	try {
		await withTransaction(async (session) => {
			// insertMany: `create` refuses the null of `publishedAt` by its type.
			const [set] = await ChallengeSetModel.insertMany(
				[
					{
						authorId: null,
						categoryId: at.like.categoryId,
						description: pack.description,
						enabled: true,
						image: imageOf(pack.id),
						name: pack.name,
						publishedAt: null,
						rewardRequirement: at.like.rewardRequirement ?? 0,
						seasonKey: pack.key,
						unlockAt: AOT_UNLOCK_AT,
					},
				],
				{ session }
			);
			if (!set) {
				throw new Error("insert failed");
			}
			const steps = await ChallengeModel.insertMany(
				pack.steps.map(({ code, key, ...step }) => ({
					...step,
					authorId: null,
					lawModuleId: at.modules.get(code),
					publishedAt: null,
					setId: set._id,
					stepKey: key,
					unlockAt: AOT_UNLOCK_AT,
				})),
				{ session }
			);
			await ChallengeRewardModel.insertMany(
				steps.map((step) => ({
					challengeId: step._id,
					itemId: at.xp,
					quantity: AOT_STEP_XP,
				})),
				{ session }
			);
			if (at.bonus.length > 0) {
				await ChallengeSetRewardModel.insertMany(
					at.bonus.map(({ itemId, quantity }) => ({
						itemId,
						quantity,
						setId: set._id,
					})),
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

/**
 * Makes the packs that are missing. Does nothing in a database without the
 * King of the Hill pack of the old site. Safe to run at any time and from two
 * servers at once: the set and step keys are unique.
 */
export async function ensureAotModePacks(): Promise<EnsureAotModePacksResult> {
	const out: EnsureAotModePacksResult = { created: [], missing: [] };
	const have = new Set(
		await ChallengeSetModel.distinct("seasonKey", {
			seasonKey: { $in: AOT_MODE_PACKS.map((pack) => pack.key) },
		})
	);
	const lacking = AOT_MODE_PACKS.filter((pack) => !have.has(pack.key));
	if (lacking.length === 0) {
		return out;
	}
	const like = await ChallengeSetModel.findOne(
		{ legacyId: PACKS.koth },
		{ _id: 1, categoryId: 1, rewardRequirement: 1 }
	).lean<{ _id: Id; categoryId: Id; rewardRequirement?: number | null }>();
	if (!like) {
		return out;
	}
	const codes = [...new Set(GOALS.map(([, , , code]) => code))];
	const [laws, items, bonus] = await Promise.all([
		LawModuleModel.find({ code: { $in: codes } }, { _id: 1, code: 1 }).lean(),
		rewardItems([{ itemLegacyId: XP_ITEM, quantity: 1 }]),
		ChallengeSetRewardModel.find(
			{ setId: like._id },
			{ itemId: 1, quantity: 1 }
		).lean<{ itemId: Id; quantity: number }[]>(),
	]);
	const modules = new Map(laws.map((law) => [law.code, law._id as Id]));
	const xp = "items" in items ? items.items[0]?.itemId : undefined;
	out.missing = [
		...codes.filter((code) => !modules.has(code)),
		...(xp ? [] : [String(XP_ITEM)]),
	];
	if (!xp || out.missing.length > 0) {
		return out;
	}
	for (const pack of lacking) {
		// biome-ignore lint/performance/noAwaitInLoops: one pack at a time
		if (await makePack(pack, { bonus, like, modules, xp })) {
			out.created.push(pack.key);
		}
	}
	return out;
}
