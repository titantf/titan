// Editing a campaign contract in the admin (titantf/titan#2089): its text, its
// steps and their order, what they ask and what they pay. Root edits any of
// them, other staff the ones they made. Contracts the server keeps in step
// itself (events, tournaments, mission packs) stay as they are.
//
// A change counts for the players who are on it too: a new goal starts their
// step at zero, a new reward is what they get when they finish it. What a player
// has finished stays finished and is never paid again.
import type {
	FactoryGoal,
	FactoryReward,
	FactorySetDetail,
	FactoryStep,
} from "@hype/contracts/challenge-factory";
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	LawModuleModel,
	type mongoose,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../admin/logs";
import { isStepOnHold } from "../game/challenges-contracts/game-fit";
import { ChallengeError } from "./errors";
import {
	actorOf,
	assertModules,
	goalOf,
	type Staff,
	type StepGoal,
} from "./factory";
import {
	assertRewards,
	assertWorkChange,
	paidNow,
	type RewardRow,
} from "./factory-edit-rewards";
import type { RewardInput } from "./factory-rewards";
import {
	bonusNeed,
	cleanItemText,
	comparePosition,
	unescapeNewlines,
} from "./rules";

type Id = mongoose.Types.ObjectId;

export interface EditStepInput {
	description: string;
	/** null: its rules stay, with `points` as the new amounts. */
	goal: StepGoal | null;
	/** Unset: a new step. */
	id?: string;
	name: string;
	opensAfterHours: number | null;
	/** One amount per goal of the step, in order. */
	points: number[];
	rewards: RewardInput[];
}

export interface EditSetInput {
	description: string;
	name: string;
	newPlayersOnly: boolean;
	rewardRequirement: number;
	rewards: RewardInput[];
	steps: EditStepInput[];
	version: string;
}

interface GoalRow {
	lawModuleId?: Id | null;
	map?: string | null;
	name?: string | null;
	parameters?: string | null;
	points: number;
}

interface StepRow extends GoalRow {
	_id: Id;
	completion?: "all" | "any" | null;
	description?: string | null;
	filter?: unknown;
	name: string;
	objectives?: GoalRow[] | null;
	opensAfterHours?: number | null;
	position?: number | null;
	stepKey?: string | null;
}

const invalid = (message: string) =>
	new ChallengeError("INVALID_INPUT", { message });

const versionOf = (set: { updatedAt?: Date | null }) =>
	set.updatedAt ? set.updatedAt.toISOString() : "";

/** The contract and its steps in order, when this staff member may edit it. */
async function editable(staff: Staff, setId: string) {
	const [set, steps] = await Promise.all([
		ChallengeSetModel.findById(setId, {
			authorId: 1,
			bonusRecheck: 1,
			description: 1,
			eventId: 1,
			name: 1,
			newPlayersOnly: 1,
			rewardRequirement: 1,
			rewardsFrom: 1,
			tournamentId: 1,
			updatedAt: 1,
		}).lean(),
		ChallengeModel.find(
			{ setId },
			{
				completion: 1,
				description: 1,
				"filter.gamemodes.any": 1,
				lawModuleId: 1,
				map: 1,
				name: 1,
				objectives: 1,
				opensAfterHours: 1,
				parameters: 1,
				points: 1,
				position: 1,
				stepKey: 1,
			}
		).lean<StepRow[]>(),
	]);
	if (!set) {
		throw new ChallengeError("NOT_FOUND", {
			message: "Campaign contract not found.",
		});
	}
	const own = set.authorId && String(set.authorId) === String(staff.userId);
	if (!(staff.isRoot || own)) {
		throw new ChallengeError("FORBIDDEN", {
			message: "You can only edit campaign contracts you created.",
		});
	}
	if (
		set.eventId ||
		set.tournamentId ||
		set.rewardsFrom ||
		steps.some((step) => step.stepKey)
	) {
		throw invalid(
			"The server keeps this campaign contract up to date itself, so it can't be edited here."
		);
	}
	return { set, steps: steps.sort(comparePosition) };
}

/** The goals of a step: its objectives, or its one module. */
const goalsOf = (step: StepRow): GoalRow[] =>
	step.objectives?.length ? step.objectives : [{ ...step, name: "" }];

/** Item cards by id, for the rewards a contract pays now. */
async function rewardCards(rows: readonly RewardRow[]) {
	const items = await StoreItemModel.find(
		{ _id: { $in: rows.map((row) => row.itemId) } },
		{ image: 1, name: 1, quality: 1, type: 1 }
	).lean();
	const byId = new Map(items.map((item) => [String(item._id), item]));
	return ({ itemId, quantity }: RewardRow): FactoryReward => {
		const item = byId.get(String(itemId));
		return {
			image: item?.image ?? "",
			itemId: String(itemId),
			name: cleanItemText(item?.name ?? "Unknown item"),
			quality: item?.quality ?? "",
			quantity,
			type: item?.type ?? "",
		};
	};
}

/** Everything the editor shows. */
export async function challengeSetDetail(
	staff: Staff,
	setId: string
): Promise<FactorySetDetail> {
	const { set, steps } = await editable(staff, setId);
	const stepIds = steps.map((step) => step._id);
	const [{ bonus, byStep }, finished, modules] = await Promise.all([
		paidNow(setId, stepIds),
		UserChallengeModel.aggregate<{ _id: Id; players: number }>([
			{ $match: { challengeId: { $in: stepIds }, status: "completed" } },
			{ $group: { _id: "$challengeId", players: { $sum: 1 } } },
		]),
		LawModuleModel.find(
			{
				_id: {
					$in: steps.flatMap((step) =>
						goalsOf(step).flatMap((goal) => goal.lawModuleId ?? [])
					),
				},
			},
			{ code: 1 }
		).lean(),
	]);
	const card = await rewardCards([bonus, ...byStep.values()].flat());
	const players = new Map(finished.map((f) => [String(f._id), f.players]));
	const codes = new Map(modules.map((m) => [String(m._id), m.code]));
	const goalView = (goal: GoalRow): FactoryGoal => ({
		code: codes.get(String(goal.lawModuleId)) ?? "",
		lawModuleId: goal.lawModuleId ? String(goal.lawModuleId) : "",
		map: goal.map ?? "",
		name: goal.name ?? "",
		parameters: goal.parameters ?? "",
		points: goal.points,
	});
	return {
		description: unescapeNewlines(set.description ?? ""),
		id: String(set._id),
		isRoot: staff.isRoot,
		name: set.name,
		newPlayersOnly: Boolean(set.newPlayersOnly),
		rewardRequirement: set.rewardRequirement,
		rewards: bonus.map(card),
		steps: steps.map(
			(step): FactoryStep => ({
				completion: step.objectives?.length ? (step.completion ?? "all") : null,
				description: unescapeNewlines(step.description ?? ""),
				finished: players.get(String(step._id)) ?? 0,
				goals: goalsOf(step).map(goalView),
				id: String(step._id),
				name: step.name,
				opensAfterHours: step.opensAfterHours ?? null,
				rewards: (byStep.get(String(step._id)) ?? []).map(card),
			})
		),
		version: versionOf(set),
	};
}

/** The form fits the steps the contract has. */
function assertSteps(input: EditSetInput, known: ReadonlyMap<string, StepRow>) {
	const ids = input.steps.flatMap((step) => step.id ?? []);
	if (new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
		throw new ChallengeError("EDIT_CONFLICT");
	}
	for (const step of input.steps) {
		const row = step.id ? known.get(step.id) : undefined;
		if (!(row || step.goal)) {
			throw invalid(`Pick what the new step "${step.name}" asks for.`);
		}
		if (row && !step.goal && goalsOf(row).length !== step.points.length) {
			throw new ChallengeError("EDIT_CONFLICT");
		}
	}
}

/** The form asks for other work than the contract does now; order is no work. */
function changesWork(
	input: EditSetInput,
	set: { rewardRequirement: number },
	steps: readonly StepRow[]
): boolean {
	if (
		input.rewardRequirement !== set.rewardRequirement ||
		input.steps.length !== steps.length
	) {
		return true;
	}
	const form = new Map(input.steps.map((step) => [step.id, step]));
	return steps.some((row) => {
		const step = form.get(String(row._id));
		return (
			!step ||
			step.goal !== null ||
			(step.opensAfterHours || null) !== (row.opensAfterHours || null) ||
			goalsOf(row).some((goal, i) => goal.points !== step.points[i])
		);
	});
}

/**
 * The mark of a pack whose bonus takes fewer steps than before (#5271): who has
 * done that many already gets no other look at it. A new goal takes a step off
 * hold, so it counts again.
 */
function recheckOf(
	input: EditSetInput,
	set: {
		bonusRecheck?: { at: Date; need: number } | null;
		rewardRequirement: number;
	},
	known: ReadonlyMap<string, StepRow>
) {
	const before = [...known.values()].filter((row) => !isStepOnHold(row.filter));
	const after = input.steps.filter(
		({ goal, id }) => goal || !isStepOnHold(known.get(id ?? "")?.filter)
	);
	const need = bonusNeed(set.rewardRequirement, before.length);
	const left = bonusNeed(input.rewardRequirement, after.length);
	return left > 0 && left < need
		? { bonusRecheck: set.bonusRecheck ?? { at: new Date(), need } }
		: {};
}

/** It asks for less than before; a new goal starts everybody at zero. */
function asksLess(
	{ goal, id, points }: EditStepInput,
	known: ReadonlyMap<string, StepRow>
): boolean {
	const row = goal ? null : known.get(id ?? "");
	return row
		? goalsOf(row).some((was, i) => (points[i] ?? was.points) < was.points)
		: false;
}

/** Takes the steps out that the form dropped; never one a player finished. */
async function removeSteps(
	steps: readonly StepRow[],
	session: mongoose.ClientSession
) {
	if (steps.length === 0) {
		return;
	}
	const challengeId = { $in: steps.map((step) => step._id) };
	const done = await UserChallengeModel.findOne(
		{ challengeId, status: "completed" },
		{ challengeId: 1 },
		{ session }
	).lean();
	if (done) {
		const name = steps.find(
			(step) => String(step._id) === String(done.challengeId)
		)?.name;
		throw invalid(
			`Players already finished "${name}", so it can't be removed. Change its goal or its reward instead.`
		);
	}
	await ChallengeRewardModel.deleteMany({ challengeId }, { session });
	await UserChallengeModel.deleteMany({ challengeId }, { session });
	await ChallengeModel.deleteMany({ _id: challengeId }, { session });
}

/** The fields of a step whose rules stay: only its amounts can change. */
function keptGoal(row: StepRow, points: readonly number[]) {
	if (!row.objectives?.length) {
		return { points: points[0] ?? row.points };
	}
	return Object.fromEntries(
		points.map((amount, i) => [`objectives.${i}.points`, amount])
	);
}

/** Writes one step at its place in the list; returns its id. */
async function writeStep(
	{ place, setId, staff }: { place: number; setId: Id; staff: Staff },
	step: EditStepInput,
	row: StepRow | undefined,
	session: mongoose.ClientSession
): Promise<Id> {
	const { description, goal, name, opensAfterHours } = step;
	const words = { description, name, position: place };
	const opens = opensAfterHours ? { opensAfterHours } : {};
	if (!row) {
		const now = new Date();
		const [made] = await ChallengeModel.create(
			[
				{
					...(goal && goalOf(goal).fields),
					...words,
					...opens,
					authorId: staff.isRoot ? null : staff.userId,
					authorSteamId: staff.isRoot ? null : staff.steamId,
					publishedAt: now,
					setId,
					unlockAt: now,
				},
			],
			{ session }
		);
		if (!made) {
			throw new Error("insert failed");
		}
		return made._id;
	}
	const fields = goal ? goalOf(goal).fields : keptGoal(row, step.points);
	// A new goal leaves nothing of the old one behind.
	const gone = goal
		? {
				filter: 1,
				task: 1,
				...(goal.objectives
					? { lawModuleId: 1, map: 1, parameters: 1 }
					: { completion: 1, objectives: 1 }),
			}
		: {};
	await ChallengeModel.updateOne(
		{ _id: row._id },
		{
			$set: { ...words, ...opens, ...fields },
			$unset: { ...gone, ...(!opensAfterHours && { opensAfterHours: 1 }) },
		},
		{ session }
	);
	if (goal) {
		await UserChallengeModel.updateMany(
			{ challengeId: row._id, status: { $ne: "completed" } },
			{ $set: { progress: 0 }, $unset: { objectiveProgress: 1 } },
			{ session }
		);
	}
	return row._id;
}

/** Saves the form of the editor: all of it, or nothing. */
export async function saveChallengeSet(
	staff: Staff,
	setId: string,
	input: EditSetInput
): Promise<FactorySetDetail> {
	const { set, steps } = await editable(staff, setId);
	const version = versionOf(set);
	if (version !== input.version) {
		throw new ChallengeError("EDIT_CONFLICT");
	}
	if (!staff.isRoot && input.newPlayersOnly !== Boolean(set.newPlayersOnly)) {
		throw new ChallengeError("FORBIDDEN", {
			message: "Only root can make a contract for new players.",
		});
	}
	const known = new Map(steps.map((step) => [String(step._id), step]));
	assertSteps(input, known);
	await assertModules(
		input.steps.flatMap(({ goal }) => (goal ? goalOf(goal).moduleIds : []))
	);
	const pays = await paidNow(
		setId,
		steps.map((step) => step._id)
	);
	await assertRewards(staff, input, pays);
	if (!staff.isRoot && changesWork(input, set, steps)) {
		await assertWorkChange(input);
	}
	const kept = new Set(input.steps.map((step) => step.id));
	const removed = steps.filter((step) => !kept.has(String(step._id)));
	await withTransaction(async (session) => {
		const { description, name, newPlayersOnly, rewardRequirement } = input;
		const saved = await ChallengeSetModel.updateOne(
			{ _id: set._id, updatedAt: set.updatedAt ?? null },
			{
				$set: {
					description,
					name,
					newPlayersOnly,
					rewardRequirement,
					...recheckOf(input, set, known),
					// Who has that much already is owed the step (./full-steps.ts, #6286).
					...(input.steps.some((step) => asksLess(step, known)) && {
						fullRecheck: new Date(),
					}),
				},
			},
			{ session }
		);
		if (saved.matchedCount === 0) {
			throw new ChallengeError("EDIT_CONFLICT");
		}
		await removeSteps(removed, session);
		await ChallengeSetRewardModel.deleteMany({ setId: set._id }, { session });
		await ChallengeSetRewardModel.insertMany(
			input.rewards.map((reward) => ({ ...reward, setId: set._id })),
			{ session }
		);
		for (const [place, step] of input.steps.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one write at a time
			const challengeId = await writeStep(
				{ place, setId: set._id, staff },
				step,
				step.id ? known.get(step.id) : undefined,
				session
			);
			await ChallengeRewardModel.deleteMany({ challengeId }, { session });
			await ChallengeRewardModel.insertMany(
				step.rewards.map((reward) => ({ ...reward, challengeId })),
				{ session }
			);
		}
		const goals = input.steps.filter((step) => step.id && step.goal).length;
		const added = input.steps.filter((step) => !step.id).length;
		await logStaffAction(
			actorOf(staff),
			`edited challenge pack "${name}" (${setId}): ${input.steps.length} steps, ${added} new, ${removed.length} removed, ${goals} with a new goal${newPlayersOnly ? ", for new players only" : ""}`,
			{ session }
		);
	});
	return await challengeSetDetail(staff, setId);
}
