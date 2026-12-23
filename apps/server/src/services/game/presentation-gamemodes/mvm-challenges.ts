// MvM mission goals (#934 Machine Attacks, #950 30 Waves) as steps of normal
// challenge packs (#1482, services/challenges/mvm-packs.ts):
// `mvm.challenge.complete` completes the goal's step for every listed player,
// with the step's reward, the set bonus and the notice every challenge has.
// Each player is paid once: a goal done before, in a pack or in the old
// checklist (`GameMvmChallenge`), pays nothing. Finishing the fifth Adventure
// mission also completes the 30 Waves `all_adventures` milestone. The round
// result is never touched.
import {
	ChallengeModel,
	ChallengeSetModel,
	GameMvmChallengeModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import { mvmChallenge, WAVE30_ADVENTURES } from "@hype/game-contract";

import { mvmStepKey } from "../../challenges/mvm-packs";
import {
	type CompletableRow,
	completeChallenge,
} from "../challenges-contracts/challenges";
import type { EventCtx } from "../core/registry";
import { type Player, playerBySteamId, unique } from "./common";

type Id = mongoose.Types.ObjectId;

/** The job that makes the packs runs at every start of the website. */
const PACK_RETRY_MS = 30_000;

interface Goal {
	challenge: string;
	mission: string;
	pack: string;
}

interface Payload extends Goal {
	map: string;
	players: string[];
}

interface Step {
	challenge: CompletableRow["challenge"];
	goal: Goal;
	set: CompletableRow["set"];
}

/** The goal's step; null while staff have its set switched off. */
async function stepOf(ctx: EventCtx, goal: Goal): Promise<Step | null> {
	const { session } = ctx;
	const challenge = await ChallengeModel.findOne(
		{ stepKey: mvmStepKey(goal) },
		{ name: 1, points: 1, setId: 1 },
		{ session }
	).lean<CompletableRow["challenge"] & { setId: Id }>();
	const set = challenge
		? await ChallengeSetModel.findById(
				challenge.setId,
				{ enabled: 1, name: 1, parkedAt: 1 },
				{ session }
			).lean()
		: null;
	if (!(challenge && set)) {
		return ctx.retry("PACK_NOT_READY", PACK_RETRY_MS);
	}
	// A set that is off because its mission left the rotation still counts a
	// run of it (a staff game, the old map still up).
	return set.enabled || set.parkedAt ? { challenge, goal, set } : null;
}

/** Completes the step for the player; true when it is new and was paid. */
async function completeStep(
	ctx: EventCtx,
	player: Player,
	{ challenge, goal, set }: Step
): Promise<boolean> {
	const { session } = ctx;
	const row = await UserChallengeModel.findOneAndUpdate(
		{ challengeId: challenge._id, userId: player.userId },
		{
			$setOnInsert: {
				completedAt: null,
				pinned: false,
				progress: 0,
				receivedAt: ctx.occurredAt,
				setId: set._id,
				status: "active",
				steamId: player.steamId,
			},
		},
		{ returnDocument: "after", session, upsert: true }
	).lean();
	if (!row || row.status === "completed") {
		return false;
	}
	// Finished and paid in the old checklist, and not carried over yet
	// (services/challenges/mvm-carry-over.ts): done, but not paid again.
	const { challenge: id, mission, pack } = goal;
	const old = await GameMvmChallengeModel.findOne(
		{ challenge: id, mission, pack, steamId: player.steamId },
		{ firstAt: 1 },
		{ session }
	).lean();
	if (old) {
		await UserChallengeModel.updateOne(
			{ _id: row._id },
			{
				$set: {
					completedAt: old.firstAt,
					progress: challenge.points,
					status: "completed",
				},
			},
			{ session }
		);
		return false;
	}
	if (row.status === "disabled") {
		await UserChallengeModel.updateOne(
			{ _id: row._id },
			{ $set: { status: "active" } },
			{ session }
		);
	}
	await completeChallenge(
		ctx,
		player.userId,
		{ challenge, row, set },
		player.steamId
	);
	return true;
}

/** Whether the player has now finished every Adventure mission. */
async function finishedAllAdventures(
	ctx: EventCtx,
	player: Player
): Promise<boolean> {
	const { session } = ctx;
	const finishes = await ChallengeModel.find(
		{
			stepKey: {
				$in: WAVE30_ADVENTURES.map((mission) =>
					mvmStepKey({ challenge: "finish", mission, pack: "wave30" })
				),
			},
		},
		{ _id: 1 },
		{ session }
	).lean();
	const done = await UserChallengeModel.countDocuments(
		{
			challengeId: { $in: finishes.map((c) => c._id) },
			status: "completed",
			userId: player.userId,
		},
		{ session }
	);
	return done >= WAVE30_ADVENTURES.length;
}

const isAdventureFinish = (goal: Goal): boolean =>
	goal.pack === "wave30" &&
	goal.challenge === "finish" &&
	WAVE30_ADVENTURES.includes(goal.mission);

export async function applyMvmChallengeComplete(
	ctx: EventCtx,
	p: Payload
): Promise<{ first: string[] }> {
	const goal: Goal = {
		challenge: p.challenge,
		mission: p.mission,
		pack: p.pack,
	};
	const def = mvmChallenge(p.pack, p.mission, p.challenge);
	if (!def || def.auto) {
		return ctx.reject(
			"UNKNOWN_CHALLENGE",
			`Unknown challenge ${mvmStepKey(goal)}`
		);
	}
	const first: string[] = [];
	const step = await stepOf(ctx, goal);
	const milestone =
		step && isAdventureFinish(goal)
			? await stepOf(ctx, {
					challenge: "all_adventures",
					mission: "milestones",
					pack: "wave30",
				})
			: null;
	for (const steamId of step ? unique(p.players) : []) {
		// biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
		const player = await playerBySteamId(ctx, steamId);
		if (step && (await completeStep(ctx, player, step))) {
			first.push(steamId);
		}
		if (milestone && (await finishedAllAdventures(ctx, player))) {
			await completeStep(ctx, player, milestone);
		}
		ctx.touch(steamId, "challenges");
	}
	ctx.audit({ challenge: mvmStepKey(goal), map: p.map });
	return { first };
}
