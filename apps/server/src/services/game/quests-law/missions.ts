// Team missions ("Team Contracts", legacy `titan/mission/*`): the server-scoped
// `missions.complete` reward event and the `mission:` contribution counters.
// The plugin draws objectives from `GET /missions/pool` and runs the mission
// locally; the server only validates the run (./goal-checks.ts) and pays the
// winners. Since #1251 a goal is one entry of the team contract pool and comes
// in through `teamcontracts.complete`; this event stays until every server has
// that plugin, and writes the same contract history.
import {
	GameMissionRunModel,
	GameMissionTallyModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import {
	MISSIONS,
	type MissionCompletePayload,
	TEAM_CONTRACT_GOAL,
} from "@hype/game-contract";

import { droppableFilter } from "../../inventory/variants";
import { counterRound } from "../challenges-contracts/round-side";
import type { CounterEntryInput, EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import type { ClientSession, ObjectId } from "../core/types";
import {
	checkGoalObjectives,
	checkGoalSpacing,
	checkGoalStart,
} from "./goal-checks";
import {
	recordTeamContractRuns,
	type TeamContractPaid,
	teamContractName,
} from "./team-contracts";

const MS = 1000;

const EXCLUDED_FUNCTIONS = /Gift(?!ing_man)|EXPPack|Fragment/i;

/** Legacy `GetRandomItem` rarity roll (1–100). */
export function rarityFor(roll: number): string {
	if (roll >= 100) {
		return "Legendary";
	}
	if (roll >= 85) {
		return "Epic";
	}
	if (roll >= 70) {
		return "Rare";
	}
	if (roll >= 45) {
		return "Uncommon";
	}
	return "Common";
}

interface ItemLean {
	_id: ObjectId;
	name: string;
	quality?: string | null;
}

async function pickItem(
	filter: Record<string, unknown>,
	session: ClientSession
): Promise<ItemLean | null> {
	const count = await StoreItemModel.countDocuments(filter, { session });
	if (count === 0) {
		return null;
	}
	return await StoreItemModel.findOne(
		filter,
		{ name: 1, quality: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.skip(randomInt(0, count))
		.lean<ItemLean>();
}

/**
 * Legacy `GetRandomItem(client, "Team Contract Rewards")` with fair RNG: one
 * in five a priced item of a rolled rarity (no gifts, EXP packs, fragments,
 * display or Titanium items), otherwise a random consumable / trading card.
 */
export async function randomRewardItem(
	session: ClientSession
): Promise<ItemLean | null> {
	const base = {
		function: { $not: EXCLUDED_FUNCTIONS },
		type: { $ne: "Display" },
		...droppableFilter(),
	};
	if (randomInt(1, 6) === 1) {
		const rarity = rarityFor(randomInt(1, 101));
		const item = await pickItem(
			{ ...base, price: { $ne: 0 }, quality: rarity },
			session
		);
		if (item) {
			return item;
		}
	}
	return await pickItem(
		{ ...base, type: { $in: ["Consumable", "Trading Card"] } },
		session
	);
}

export async function completeMission(
	ctx: EventCtx,
	p: MissionCompletePayload
) {
	const { session, server } = ctx;
	await checkGoalStart(ctx, p.startedAt);
	const exists = await GameMissionRunModel.exists({
		missionKey: p.missionKey,
		serverId: server._id,
	}).session(session);
	if (exists) {
		ctx.reject("DUPLICATE_MISSION", "This mission was already rewarded");
	}
	await checkGoalSpacing(ctx);
	await checkGoalObjectives(ctx, p);
	const [run] = await GameMissionRunModel.create(
		[
			{
				completedAt: ctx.occurredAt,
				gameEventId: ctx.gameEventId,
				missionKey: p.missionKey,
				mode: p.mode,
				objectives: p.objectives,
				serverId: server._id,
				startedAt: new Date(p.startedAt * MS),
				team: p.team,
				winners: p.winners,
			},
		],
		{ session }
	);
	const profiles = await ProfileModel.find(
		{ steamId: { $in: p.winners } },
		{ steamId: 1, userId: 1 },
		{ session }
	).lean<{ steamId: string; userId: ObjectId }[]>();
	const byId = new Map(profiles.map((pr) => [pr.steamId, pr]));
	const rewards: {
		itemId: string | null;
		itemName: string;
		itemQuality: string;
		steamId: string;
		xp: number;
	}[] = [];
	const paid: TeamContractPaid[] = [];
	for (const steamId of p.winners) {
		const profile = byId.get(steamId);
		if (!profile?.userId) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: grants run in order in one transaction
		const item = await randomRewardItem(session);
		const grant: Reward[] = [
			{
				baseMilliXp: MISSIONS.rewardXp * MS,
				kind: "xp",
				reason: "teamContract",
			},
		];
		if (item) {
			grant.push({ itemRef: String(item._id), kind: "item", qty: 1 });
		}
		const summary = await ctx.rewards.grant(profile.userId, grant, {
			earned: {
				kind: "team-contract",
				name: teamContractName(TEAM_CONTRACT_GOAL),
			},
			reason: "missions.complete",
		});
		const reward = {
			itemId: item ? String(item._id) : null,
			itemName: item?.name ?? "",
			itemQuality: item?.quality ?? "",
			steamId,
			xp: summary.xp,
		};
		rewards.push(reward);
		paid.push({ steamId, userId: profile.userId, xp: summary.xp });
		ctx.notice(steamId, "missions.rewarded", reward);
	}
	if (run) {
		await recordTeamContractRuns(ctx, {
			kind: TEAM_CONTRACT_GOAL,
			paid,
			runId: run._id,
			startedAt: run.startedAt,
		});
	}
	return { rewards, runId: String(run?._id) };
}

const isTeam = (t: string | undefined): t is "red" | "blue" =>
	t === "red" || t === "blue";

/** `mission:<missionKey>:<team>`: per-player contribution (audit only). */
export async function applyMissionCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[]
): Promise<{ ignored: string[] }> {
	const ignored: string[] = [];
	const { steamId } = ctx;
	// One bulkWrite for every tally (was one upsert per entry), in entry order.
	const writes: {
		delta: number;
		missionKey: string;
		steamId: string;
		team: "blue" | "red";
	}[] = [];
	// Who is on BLU in Slender Fortress waits for the next round (#1747).
	const slender = (await counterRound(ctx))?.slender === true;
	for (const e of entries) {
		const [missionKey, team] = e.parts;
		if (
			!(steamId && missionKey && isTeam(team) && e.parts.length === 2) ||
			(slender && team === "blue")
		) {
			ignored.push(e.key);
			continue;
		}
		writes.push({ delta: e.delta, missionKey, steamId, team });
	}
	if (writes.length > 0) {
		await GameMissionTallyModel.bulkWrite(
			writes.map((w) => ({
				updateOne: {
					filter: {
						missionKey: w.missionKey,
						serverId: ctx.server._id,
						steamId: w.steamId,
						team: w.team,
					},
					update: { $inc: { points: w.delta } },
					upsert: true,
				},
			})),
			{ ordered: true, session: ctx.session }
		);
	}
	return { ignored };
}
