// The contracts of an event (#1495): what the host designs in the event form
// becomes one challenge pack that belongs to the event. It counts on the
// event's server only, a player gets it by being on that server while the
// event runs (services/challenges/auto-start.ts), and its dates are those of
// the event (./campaign-dates.ts). Rewards and finished contracts stay.
//
// A pack belongs to an event when its `eventId` is the series root and the
// root's `challengeSetId` is the pack. A pack staff linked by hand has no
// `eventId`: nothing here touches it.
//
// Staff give rewards from the catalogue. Any other host gives their own items
// (#1496): held here, paid by the game, returned when the event is over
// (services/item-rewards/campaign.ts).
import type {
	EventCampaignForEdit,
	EventCampaignInput,
	EventCampaignPlan,
} from "@hype/contracts/event-campaign";
import {
	type PlayerContractTaskShape,
	playerContractTaskInputSchema,
	playerContractTaskName,
} from "@hype/contracts/player-contracts";
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	GameServerModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";

import { eventCategoryId } from "../challenges/factory";
import { assertRewardItems } from "../challenges/factory-rewards";
import { challengeRewards, setRewards } from "../challenges/views";
import {
	closeCampaign,
	finishPot,
	type Giver,
	heldByCampaign,
	holdCampaign,
	prepareGiver,
	returnCampaign,
	taskPot,
} from "../item-rewards/campaign";
import { type BuiltTask, buildTasks } from "../player-contracts/law";
import { type Actor, EventError, isRootActor, isStaff } from "./access";
import { refreshPlayers } from "./campaign-dates";
import { type EventTimes, effectiveEnd, HOUR_MS } from "./schedule";
import type { ObjectIdT, Session } from "./types";

const { ObjectId } = mongoose.Types;

/** "1. " in front of a generated task name: a campaign has its own order. */
const TASK_NUMBER = /^\d+\. /;

/** "Kills as Soldier in pl_upward": what a contract asks for. */
export const taskWords = (task: PlayerContractTaskShape): string =>
	playerContractTaskName(0, task).replace(TASK_NUMBER, "");

/* ---------------------------------- save ---------------------------------- */

interface Prepared {
	/** undefined: the contracts and rewards stay as they are. */
	built?: {
		by: Actor;
		/** Set when the rewards are the host's own items. */
		giver: Giver | null;
		plan: EventCampaignPlan;
		tasks: BuiltTask[];
	};
	campaign: EventCampaignInput;
}

const allRewards = (plan: EventCampaignPlan) => [
	...plan.contracts.flatMap((c) => c.rewards),
	...plan.finish.rewards,
];

/**
 * Check the campaign of the form before the event is saved: the objectives,
 * goals a player can reach while the event runs, and the rewards. undefined
 * and null (keep, take off) go through as they are.
 */
export async function prepareCampaign(
	actor: Actor,
	campaign: EventCampaignInput | null | undefined,
	times: EventTimes
): Promise<Prepared | null | undefined> {
	if (!campaign) {
		return campaign;
	}
	const { plan } = campaign;
	if (!plan) {
		return { campaign };
	}
	const hours = Math.max(
		1,
		(effectiveEnd(times).getTime() - times.startAt.getTime()) / HOUR_MS
	);
	const tasks = await buildTasks(
		// The campaign as a whole is tied to the event's server.
		plan.contracts.map((c) => ({ ...c.task, servers: undefined })),
		hours,
		"Contract"
	);
	if (isStaff(actor)) {
		await assertRewardItems(allRewards(plan), { isRoot: isRootActor(actor) });
	}
	const giver = isStaff(actor) ? null : await prepareGiver(actor, plan);
	return { built: { by: actor, giver, plan, tasks }, campaign };
}

/** The Titan server at an event's address: a campaign cannot do without one. */
async function campaignServer(
	address: string,
	session: Session
): Promise<ObjectIdT> {
	const server = address
		? await GameServerModel.findOne({ address }, { _id: 1 }, { session }).lean()
		: null;
	if (!server) {
		throw new EventError(
			"INVALID_CAMPAIGN",
			"Choose the titan.tf server of the event: its contracts count there only"
		);
	}
	return server._id;
}

const isStarted = async (setId: ObjectIdT, session?: Session) =>
	(await UserChallengeModel.exists({ setId }).session(session ?? null)) !==
	null;

async function deletePlan(setId: ObjectIdT, session: Session) {
	await returnCampaign(setId, session);
	const challenges = await ChallengeModel.find(
		{ setId },
		{ _id: 1 },
		{ session }
	).lean();
	await ChallengeRewardModel.deleteMany(
		{ challengeId: { $in: challenges.map((c) => c._id) } },
		{ session }
	);
	await ChallengeModel.deleteMany({ setId }, { session });
	await ChallengeSetRewardModel.deleteMany({ setId }, { session });
}

interface Host {
	hostId: ObjectIdT | null;
	hostSteamId: string | null;
}

async function insertPlan(
	setId: ObjectIdT,
	{ giver, plan, tasks }: NonNullable<Prepared["built"]>,
	host: Host,
	now: Date,
	session: Session
) {
	const rows = tasks.map((task, position) => ({
		_id: new ObjectId(),
		authorId: host.hostId,
		authorSteamId: host.hostSteamId,
		// A contract with a name of its own says under it what to do.
		description: plan.contracts[position]?.name ? taskWords(task.data) : "",
		filter: task.filter,
		lawModuleId: task.lawModuleId,
		name: plan.contracts[position]?.name || taskWords(task.data),
		points: task.goal,
		position,
		publishedAt: now,
		setId,
		task: { ...task.data, goal: task.goal },
		unlockAt: now,
	}));
	await ChallengeModel.insertMany(rows, { session });
	const rewards = rows.flatMap((row, i) =>
		(plan.contracts[i]?.rewards ?? []).map((r) => ({
			...r,
			challengeId: row._id,
		}))
	);
	if (rewards.length > 0) {
		await ChallengeRewardModel.insertMany(rewards, { session });
	}
	if (plan.finish.rewards.length > 0) {
		await ChallengeSetRewardModel.insertMany(
			plan.finish.rewards.map((r) => ({ ...r, setId })),
			{ session }
		);
	}
	if (giver) {
		const lines = (list: EventCampaignPlan["finish"]["rewards"]) =>
			list.map((r) => ({ ...r, itemId: new ObjectId(r.itemId) }));
		const pots = [
			...rows.map((row, i) => ({
				lines: lines(plan.contracts[i]?.rewards ?? []),
				ref: taskPot(row._id),
			})),
			{ lines: lines(plan.finish.rewards), ref: finishPot(setId) },
		];
		await holdCampaign(
			giver,
			pots.filter((pot) => pot.lines.length > 0),
			now,
			session
		);
	}
}

/** -1: finishing it pays nothing. 0: all contracts. Else how many. */
function rewardRequirement({ contracts, finish }: EventCampaignPlan): number {
	if (finish.rewards.length === 0) {
		return -1;
	}
	return finish.count === contracts.length ? 0 : finish.count;
}

/** The event's own pack: null when it has none, or one that staff linked. */
export async function ownPackId(
	root: { _id: ObjectIdT; challengeSetId?: ObjectIdT | null },
	session?: Session
): Promise<ObjectIdT | null> {
	if (!root.challengeSetId) {
		return null;
	}
	const pack = await ChallengeSetModel.exists({
		_id: root.challengeSetId,
		eventId: root._id,
	}).session(session ?? null);
	return pack ? root.challengeSetId : null;
}

/** Take the campaign off its event: gone, or closed when players have it. */
async function removePack(setId: ObjectIdT, now: Date, session: Session) {
	await closeCampaign(setId, now, session);
	if (await isStarted(setId, session)) {
		const pack = await ChallengeSetModel.findById(
			setId,
			{ expiresAt: 1 },
			{ session }
		).lean();
		if (!pack?.expiresAt || pack.expiresAt > now) {
			await ChallengeSetModel.updateOne(
				{ _id: setId },
				{ $set: { expiresAt: now } },
				{ session }
			);
			await refreshPlayers(setId, now, session);
		}
		return;
	}
	await deletePlan(setId, session);
	await ChallengeSetModel.deleteOne({ _id: setId }, { session });
}

/** The saved values of a pack's own row, from the form and the event. */
const packFields = (
	host: Host,
	serverId: ObjectIdT,
	prepared: Prepared | undefined
) => ({
	authorId: host.hostId,
	authorSteamId: host.hostSteamId,
	serverId,
	...(prepared
		? {
				description: prepared.campaign.description,
				image: prepared.campaign.image,
				name: prepared.campaign.name,
			}
		: {}),
	...(prepared?.built
		? {
				rewardPlayers: prepared.built.giver?.players ?? 0,
				rewardRequirement: rewardRequirement(prepared.built.plan),
				rewardsFrom: prepared.built.giver?.userId ?? null,
				rewardsReturnedAt: null,
			}
		: {}),
});

/**
 * Whether the rewards of a pack are someone else's: a player's items are for
 * that player to change, staff rewards for staff. Items that went back lock
 * nothing.
 */
async function isLocked(
	setId: ObjectIdT,
	actor: Actor | null,
	session?: Session
): Promise<boolean> {
	const opts = session ? { session } : {};
	const set = await ChallengeSetModel.findById(
		setId,
		{ rewardsFrom: 1, rewardsReturnedAt: 1 },
		opts
	).lean();
	if (set?.rewardsFrom) {
		return !set.rewardsReturnedAt && String(set.rewardsFrom) !== actor?.userId;
	}
	if (isStaff(actor)) {
		return false;
	}
	const challenges = await ChallengeModel.find(
		{ setId },
		{ _id: 1 },
		opts
	).lean();
	const challengeId = { $in: challenges.map((c) => c._id) };
	const paid = [
		await ChallengeSetRewardModel.countDocuments({ setId }, opts),
		await ChallengeRewardModel.countDocuments({ challengeId }, opts),
	];
	return paid.some((n) => n > 0);
}

/** Change the pack an event has: its contracts only while no player has it. */
async function updatePack(
	packId: ObjectIdT,
	{
		fields,
		host,
		prepared,
	}: {
		fields: ReturnType<typeof packFields>;
		host: Host;
		prepared: Prepared | undefined;
	},
	session: Session,
	now: Date
) {
	if (prepared?.built) {
		if (await isStarted(packId, session)) {
			throw new EventError(
				"INVALID_STATE",
				"Players already have these contracts: they and their rewards cannot change any more"
			);
		}
		if (await isLocked(packId, prepared.built.by, session)) {
			throw new EventError(
				"FORBIDDEN",
				"Someone else gives the rewards of this campaign: only they can change its contracts"
			);
		}
		await deletePlan(packId, session);
		await insertPlan(packId, prepared.built, host, now, session);
	}
	const before = await ChallengeSetModel.findOneAndUpdate(
		{ _id: packId },
		{ $set: fields },
		{ returnDocument: "before", session }
	).lean<{ name: string; serverId?: ObjectIdT | null }>();
	if (
		before &&
		(String(before.serverId) !== String(fields.serverId) ||
			(prepared && before.name !== prepared.campaign.name))
	) {
		await refreshPlayers(packId, now, session);
	}
}

/**
 * Save the campaign of an event in the event's own transaction and return the
 * pack for its `challengeSetId` (null: no campaign). The pack starts closed:
 * call `syncEventPack` once the dates of the event are saved.
 */
export async function saveCampaign(
	{
		host,
		packId,
		prepared,
		rootId,
		serverIp,
	}: {
		host: Host;
		/** The pack the event has now (`ownPackId`). */
		packId: ObjectIdT | null;
		prepared: Prepared | null | undefined;
		rootId: ObjectIdT;
		serverIp: string;
	},
	session: Session,
	now = new Date()
): Promise<ObjectIdT | null> {
	if (prepared === null) {
		if (packId) {
			await removePack(packId, now, session);
		}
		return null;
	}
	if (!(prepared || packId)) {
		return null;
	}
	const serverId = await campaignServer(serverIp, session);
	const fields = packFields(host, serverId, prepared);
	if (packId) {
		await updatePack(packId, { fields, host, prepared }, session, now);
		return packId;
	}
	if (!prepared?.built) {
		throw new EventError(
			"INVALID_CAMPAIGN",
			"Add at least one contract to the campaign"
		);
	}
	const categoryId = await eventCategoryId();
	if (!categoryId) {
		throw new EventError("UNAVAILABLE", "The Events group is missing");
	}
	const [set] = await ChallengeSetModel.create(
		[
			{
				...fields,
				categoryId,
				enabled: true,
				eventId: rootId,
				expiresAt: now,
				publishedAt: now,
				unlockAt: now,
			},
		],
		{ session }
	);
	if (!set) {
		throw new Error("Campaign insert failed");
	}
	await insertPlan(set._id, prepared.built, host, now, session);
	return set._id;
}

/* ---------------------------------- read ---------------------------------- */

/** The campaign of an event for its form; null when it has none of its own. */
export async function campaignForEdit(
	root: { _id: ObjectIdT; challengeSetId?: ObjectIdT | null },
	viewer: Actor | null
): Promise<EventCampaignForEdit | null> {
	const packId = await ownPackId(root);
	const set = packId
		? await ChallengeSetModel.findById(packId, {
				description: 1,
				image: 1,
				name: 1,
				rewardPlayers: 1,
				rewardRequirement: 1,
				rewardsFrom: 1,
			}).lean()
		: null;
	if (!set) {
		return null;
	}
	const challenges = await ChallengeModel.find(
		{ setId: set._id },
		{ name: 1, task: 1 }
	)
		.sort({ position: 1, _id: 1 })
		.lean();
	const own = !!viewer && String(set.rewardsFrom) === viewer.userId;
	const [taskRewards, packRewards, started, rewardsLocked, held] =
		await Promise.all([
			challengeRewards(challenges.map((c) => c._id)),
			setRewards([set._id]),
			isStarted(set._id),
			isLocked(set._id, viewer),
			own ? heldByCampaign(set._id) : [],
		]);
	return {
		contracts: challenges.map((c) => {
			const task = playerContractTaskInputSchema.safeParse(c.task);
			return {
				id: String(c._id),
				// Named after its task: the name follows a changed task.
				name: task.success && c.name === taskWords(task.data) ? "" : c.name,
				rewards: taskRewards.get(String(c._id)) ?? [],
				task: task.success ? { ...task.data, servers: undefined } : null,
			};
		}),
		description: set.description ?? "",
		finish: {
			count: Math.max(0, set.rewardRequirement ?? 0),
			rewards: packRewards.get(String(set._id)) ?? [],
		},
		held,
		image: set.image ?? "",
		name: set.name,
		players: set.rewardPlayers ?? 0,
		rewardsLocked,
		started,
	};
}
