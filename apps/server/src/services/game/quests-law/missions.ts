// Team missions ("Team Contracts", legacy `titan/mission/*`): the server-scoped
// `missions.complete` reward event and the `mission:` contribution counters.
// The plugin draws objectives from `GET /missions/pool` and runs the mission
// locally; the server only validates the run (goals: mission-goals.ts) and
// pays the winners.
import {
	GameMissionDefModel,
	GameMissionRunModel,
	GameMissionTallyModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import type { MissionCompletePayload } from "@hype/game-contract";
import { MISSIONS } from "@hype/game-contract";

import { droppableFilter } from "../../inventory/variants";
import { countSessionsAt } from "../core/presence";
import type { CounterEntryInput, EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import type { ClientSession, ObjectId } from "../core/types";
import { checkMissionGoals } from "./mission-goals";

const MS = 1000;
/** Clock slack between the plugin's mission start and the event (seconds). */
const START_SLACK_SECONDS = 60;

const EXCLUDED_FUNCTIONS = /Gift|EXPPack|Fragment/iu;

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
	const occurred = Math.floor(ctx.occurredAt.getTime() / MS);
	if (p.startedAt > occurred + START_SLACK_SECONDS) {
		ctx.reject("INVALID_PAYLOAD", "Mission starts after its completion");
	}
	if (occurred - p.startedAt > MISSIONS.maxSeconds + START_SLACK_SECONDS) {
		ctx.reject("EXPIRED", "Mission ran longer than its time limit");
	}
	if (server.trust !== "dev") {
		// Legacy checked the head-count when the mission STARTED (players may
		// leave before it completes); judged as of then, so a replay after an
		// outage counts the sessions of that time, not the ones open now.
		const open = await countSessionsAt(
			server._id,
			new Date(Math.min(p.startedAt, occurred) * MS),
			session
		);
		if (open < MISSIONS.minPlayers) {
			ctx.reject("NOT_ENOUGH_PLAYERS", "Too few players for a team mission");
		}
	}
	const exists = await GameMissionRunModel.exists({
		missionKey: p.missionKey,
		serverId: server._id,
	}).session(session);
	if (exists) {
		ctx.reject("DUPLICATE_MISSION", "This mission was already rewarded");
	}
	const last = await GameMissionRunModel.findOne(
		{ serverId: server._id },
		{ completedAt: 1 },
		{ session }
	)
		.sort({ completedAt: -1 })
		.lean<{ completedAt: Date }>();
	if (
		last &&
		Math.abs(ctx.occurredAt.getTime() - last.completedAt.getTime()) <
			MISSIONS.minIntervalSeconds * MS
	) {
		ctx.reject("TOO_SOON", "Another mission was rewarded less than 30 min ago");
	}
	const defs = await GameMissionDefModel.find(
		{ enabled: true, key: { $in: p.objectives } },
		{ key: 1, points: 1, score: 1 },
		{ session }
	).lean<{ key: string; points?: number; score?: number }[]>();
	if (defs.length !== p.objectives.length) {
		ctx.reject("UNKNOWN_OBJECTIVE", "Objective not in the mission pool");
	}
	if (p.mode === "scoring" && defs.some((d) => (d.score ?? 0) <= 0)) {
		ctx.reject("UNKNOWN_OBJECTIVE", "Objective cannot be used for scoring");
	}
	await checkMissionGoals(ctx, p, defs);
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
		ctx.notice(steamId, "missions.rewarded", reward);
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
	for (const e of entries) {
		const [missionKey, team] = e.parts;
		if (!(steamId && missionKey && isTeam(team) && e.parts.length === 2)) {
			ignored.push(e.key);
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, few keys
		await GameMissionTallyModel.updateOne(
			{ missionKey, serverId: ctx.server._id, steamId, team },
			{ $inc: { points: e.delta } },
			{ session: ctx.session, upsert: true }
		);
	}
	return { ignored };
}
