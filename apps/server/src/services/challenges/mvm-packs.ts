// The MvM missions as normal challenge packs (#1482): Machine Attacks, 30 Waves
// and Hellburg (#1856). Each goal the game servers report is one step
// (`Challenge.stepKey`) and each mission one set, so they are tracked, shown
// and paid like every other challenge. ./mvm-packs-data.ts says what is in them.
//
// The `challenges-ensure-mvm-packs` job makes what is missing and hides the
// set of a mission that is out of play until the mission is back. Names, texts
// and rewards are staff's after that, like the season packs: a rewritten text
// only replaces the old one (./mvm-packs-old-texts.ts). A step counts in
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
import type { LawFilter, MvmChallengeMission } from "@hype/game-contract";

import { missionInPlay } from "../servers/map-pools/episodes";
import { ensureTitleDefinition } from "../titles/grants";
import { ensureModeModules, MVM_STEP } from "./mode-modules";
import {
	MVM_SETS,
	MVM_STEP_XP,
	type MvmSet,
	type MvmStep,
} from "./mvm-packs-data";
import { OLD_SET_MAPS, OLD_STEP_TEXTS } from "./mvm-packs-old-texts";
import {
	bannerOf,
	categoryId,
	fillCategoryBanner,
	rewardItems,
} from "./season-pack";

type Id = mongoose.Types.ObjectId;

const XP_ITEM = 2302;
const GEMS_ITEM = 2303;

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
	const category = await categoryId(set.category, await bannerOf(set));
	const title = set.bonus?.title
		? await ensureTitleDefinition(set.bonus.title)
		: null;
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
						image: set.image ?? "",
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
						...(title
							? [{ itemId: title._id, quantity: 1, setId: made._id }]
							: []),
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
	/** Steps that got their mission's new maps. */
	renewedMaps: number;
	/** Steps that got the catalogue's new text. */
	renewedTexts: number;
	/** Sets shown again because their mission is back. */
	unparked: string[];
}

interface SetRow {
	_id: Id;
	enabled: boolean;
	image?: string | null;
	parkedAt?: Date | null;
	seasonKey?: string | null;
}

/** Gives a set that was made before its picture that picture. Staff's stays. */
async function fillImage(row: SetRow, set: MvmSet) {
	if (set.image && !row.image) {
		await ChallengeSetModel.updateOne(
			{ _id: row._id, image: { $in: [null, ""] } },
			{ $set: { image: set.image } }
		);
	}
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

/** Gives the steps that still have their old text the new one (#1741). */
async function renewTexts(): Promise<number> {
	const writes = MVM_SETS.flatMap((set) => set.steps).flatMap((step) => {
		const old = OLD_STEP_TEXTS.get(step.key);
		return old
			? [
					{
						updateOne: {
							filter: { description: old, stepKey: step.key },
							update: { $set: { description: step.description } },
						},
					},
				]
			: [];
	});
	const { modifiedCount } = await ChallengeModel.bulkWrite(writes);
	return modifiedCount;
}

/** Gives the steps that still have their set's old maps the new ones (#2444). */
async function renewMaps(): Promise<number> {
	const writes = MVM_SETS.flatMap((set) => {
		const old = OLD_SET_MAPS.get(set.key);
		return old
			? [
					{
						updateMany: {
							filter: {
								"filter.maps.any": { $size: old.length },
								"filter.maps.any.pattern": { $all: [...old] },
								stepKey: { $in: set.steps.map((step) => step.key) },
							},
							update: { $set: { filter: mapsOf(set.mission) } },
						},
					},
				]
			: [];
	});
	const { modifiedCount } = await ChallengeModel.bulkWrite(writes);
	return modifiedCount;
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
		renewedMaps: 0,
		renewedTexts: 0,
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
		{ enabled: 1, image: 1, parkedAt: 1, seasonKey: 1 }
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
		await fillImage(row, set);
		await park(row, set.key, live, now, out);
	}
	out.renewedTexts = await renewTexts();
	out.renewedMaps = await renewMaps();
	return out;
}
