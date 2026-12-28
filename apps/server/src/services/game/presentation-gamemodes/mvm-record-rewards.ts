// What a ranked MvM run pays for new best times and for players passed (#1980),
// on top of its rating (./mvm-rating.ts). The stars: ./mvm-star-rewards.ts. The
// numbers are MVM_RECORD_REWARDS in @hype/game-contract. A PR and a WR pay once
// per mission and day, passing the same player pays once, and the XP is inside
// the daily limit of the rating.
import { missionWithMap } from "@hype/contracts/map-names";
import {
	type mongoose,
	NovusMissionCompletionModel,
	NovusWaveModel,
} from "@hype/db";
import {
	ECONOMY_XP_BASE,
	MVM_RECORD_REWARDS,
	type MvmRunReward,
	mvmRecordShare,
} from "@hype/game-contract";

import { missionNamed } from "../../stats/mission-records";
import { GameRejection } from "../core/errors";
import type { RewardKernel } from "../core/rewards";
import type { ObjectId } from "../core/types";
import { utcDay } from "./common";
import {
	boardBefore,
	type RecordKind,
	type Standing,
	standingOf,
} from "./mvm-standing";
import { sameMission, type TimeField } from "./mvm-times";

/** A player a ranked run can pay: they were in enough of its waves. */
export interface PaidPlayer {
	/** They got the day's last bonus: no more XP today. */
	dayPaid: boolean;
	rewards: RewardKernel;
	steamId: string;
	/** The game only logs what the run gave: the website or the next join says it. */
	untold?: boolean;
	userId: ObjectId;
}

export interface FinishedRun {
	at: Date;
	field: TimeField;
	seconds: number;
	sessionId: ObjectId;
	team: readonly string[];
}

export interface RunRewards {
	/** Every player passed, so none of them pays again. */
	passed: string[];
	rewards: MvmRunReward[];
}

/**
 * A chest for what the player did. False when the catalogue has no such chest:
 * the rest of the run is still paid.
 */
export async function giveChest(
	{ rewards, untold, userId }: PaidPlayer,
	tier: string,
	mission: string
): Promise<boolean> {
	try {
		const found = untold ? { method: "reward" as const, untold } : undefined;
		await rewards.grant(userId, [{ found, kind: "chest", tier }], {
			earned: { kind: "mission", name: mission },
			reason: "missions.record",
		});
		return true;
	} catch (error) {
		// Thrown before anything is written.
		if (error instanceof GameRejection && error.code === "REWARD_MISSING") {
			return false;
		}
		throw error;
	}
}

/** What earlier runs of the mission paid a player. */
interface PaidBefore {
	passed: Set<string>;
	today: Set<string>;
}

interface PaidRow {
	completedAt: Date;
	extendedUpgrades?: boolean;
	passed?: string[];
	rewards?: MvmRunReward[];
	steamId: string;
	teamSize?: number;
	x1000?: boolean;
}

async function paidBefore(
	{ at, field, sessionId }: FinishedRun,
	players: readonly PaidPlayer[],
	session: mongoose.ClientSession
): Promise<Map<string, PaidBefore>> {
	const rows = await NovusMissionCompletionModel.find(
		{
			...sameMission(field),
			"rewards.0": { $exists: true },
			sessionId: { $ne: sessionId },
			steamId: { $in: players.map(({ steamId }) => steamId) },
		},
		{
			_id: 0,
			completedAt: 1,
			extendedUpgrades: 1,
			passed: 1,
			rewards: 1,
			steamId: 1,
			teamSize: 1,
			x1000: 1,
		},
		{ session }
	).lean<PaidRow[]>();
	const out = new Map<string, PaidBefore>(
		players.map(({ steamId }) => [
			steamId,
			{ passed: new Set(), today: new Set() },
		])
	);
	const day = utcDay(at);
	for (const row of rows) {
		const before = out.get(row.steamId);
		const sameBoard =
			row.teamSize === field.teamSize &&
			row.x1000 === field.x1000 &&
			Boolean(row.extendedUpgrades) === Boolean(field.extendedUpgrades);
		for (const rival of (sameBoard && row.passed) || []) {
			before?.passed.add(rival);
		}
		for (const { kind } of utcDay(row.completedAt) === day
			? (row.rewards ?? [])
			: []) {
			before?.today.add(kind);
		}
	}
	return out;
}

/** The new wave bests of each player in the run, each wave once. */
async function wavesOf(
	sessionId: ObjectId,
	session: mongoose.ClientSession
): Promise<Map<string, RecordKind[]>> {
	const rows = await NovusWaveModel.find(
		{ record: { $exists: true }, sessionId, success: true },
		{ _id: 0, record: 1, steamId: 1, wave: 1 },
		{ session }
	).lean<{ record: RecordKind; steamId: string; wave: number }[]>();
	const waves = new Map<string, Map<number, RecordKind>>();
	for (const { record, steamId, wave } of rows) {
		const own = waves.get(steamId) ?? new Map<number, RecordKind>();
		own.set(wave, own.get(wave) === "wr" ? "wr" : record);
		waves.set(steamId, own);
	}
	return new Map([...waves].map(([id, own]) => [id, [...own.values()]]));
}

/** What a player earned, before the XP is given. */
function earned(
	standing: Standing,
	steamId: string,
	before: PaidBefore,
	waves: readonly RecordKind[]
): RunRewards {
	const own = standing.players.get(steamId);
	const rewards: MvmRunReward[] = [];
	const { today } = before;
	const seconds = own?.seconds === undefined ? {} : { seconds: own.seconds };
	if (own?.record === "wr" && !today.has("wr")) {
		rewards.push({ kind: "wr", ...seconds });
	} else if (own?.record && !(today.has("pr") || today.has("wr"))) {
		rewards.push({ kind: "pr", ...seconds });
	}
	const passed = (own?.passed ?? []).filter((id) => !before.passed.has(id));
	if (passed.length > 0) {
		rewards.push({
			kind: "passed",
			passed: passed.length,
			place: standing.place,
		});
	}
	if (waves.length > 0) {
		const waveWrs = waves.filter((record) => record === "wr").length;
		rewards.push({
			kind: "waves",
			...(waveWrs > 0 ? { waveWrs } : {}),
			...(waves.length > waveWrs ? { wavePrs: waves.length - waveWrs } : {}),
		});
	}
	return { passed, rewards };
}

/** Gives a reward its XP and its chest, and returns it with what it gave. */
async function give(
	player: PaidPlayer,
	reward: MvmRunReward,
	mission: string
): Promise<MvmRunReward> {
	const { xp } = await player.rewards.grant(
		player.userId,
		[
			{
				baseMilliXp: Math.round(
					ECONOMY_XP_BASE.missionCompleted * 1000 * mvmRecordShare(reward)
				),
				kind: "xp",
				reason: "mvmRecord",
			},
		],
		{ reason: "mvmRecord" }
	);
	const { chest } = MVM_RECORD_REWARDS.wr;
	const got = reward.kind === "wr" && (await giveChest(player, chest, mission));
	return { ...reward, ...(got ? { chest } : {}), xp };
}

/**
 * Pays the new best times of a ranked run and returns what each player got.
 * Call it once per run, before its completion rows are written.
 */
export async function payRecords(
	run: FinishedRun,
	players: readonly PaidPlayer[],
	session: mongoose.ClientSession
): Promise<Map<string, RunRewards>> {
	const out = new Map<string, RunRewards>();
	const due = players.filter(({ dayPaid }) => !dayPaid);
	if (due.length === 0) {
		return out;
	}
	const board = await boardBefore(run.field, run, session);
	const standing = standingOf(board, {
		team: [...run.team],
		time: run.seconds,
	});
	const before = await paidBefore(run, due, session);
	const waves = await wavesOf(run.sessionId, session);
	const { name } = await missionNamed(run.field);
	const mission = missionWithMap({ map: run.field.map, name });
	for (const player of due) {
		const { steamId } = player;
		const { passed, rewards } = earned(
			standing,
			steamId,
			before.get(steamId) ?? { passed: new Set(), today: new Set() },
			waves.get(steamId) ?? []
		);
		const given: MvmRunReward[] = [];
		for (const reward of rewards) {
			// biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
			given.push(await give(player, reward, mission));
		}
		out.set(steamId, { passed, rewards: given });
	}
	return out;
}
