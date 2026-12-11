// Create (fund and publish) a player contract. Everything is decided here,
// from the server's own data: author gates, text, tasks, money limits. One
// transaction per create, serialised per author by a write to the author's
// PlayerContractAuthor row, so the open-contract and daily limits cannot be
// raced: it debits the pool (escrow) and the fee (burned), writes the
// Contract, its game meta and task templates, and the PlayerContract, then
// publishes it at once for a trusted author or queues it for review.
import type {
	PlayerContractCreateInput,
	PlayerContractCreateResult,
} from "@hype/contracts/player-contracts";
import {
	PLAYER_CONTRACT_LIMITS as L,
	playerContractCost,
} from "@hype/contracts/player-contracts";
import {
	ContractModel,
	ContractTaskModel,
	GameContractMetaModel,
	mongoose,
	PlayerContractAuthorModel,
	PlayerContractModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { toSummaries } from "./dto";
import { contractInvalid, PlayerContractError } from "./errors";
import { authorReasons, standingOf } from "./gates";
import { buildTasks } from "./law";
import { fundContract, usd } from "./money";
import { goLive, isTrustedAuthor } from "./state";
import { authorDisplayName, cleanContractText } from "./text";

const DAY_MS = 86_400_000;
const OPEN = ["pending", "live"] as const;

const utcDay = (now: Date) =>
	new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);

/** Pool funded by `authorId` since the start of the UTC day of `now`. */
export async function fundedToday(
	authorId: mongoose.Types.ObjectId | string,
	now: Date,
	session?: mongoose.ClientSession
): Promise<number> {
	const [row] = await PlayerContractModel.aggregate<{ total: number }>([
		{
			$match: {
				authorId: new mongoose.Types.ObjectId(String(authorId)),
				createdAt: { $gte: utcDay(now) },
			},
		},
		{ $group: { _id: null, total: { $sum: "$poolCents" } } },
	]).session(session ?? null);
	return row?.total ?? 0;
}

export async function createPlayerContract(
	userId: string,
	input: PlayerContractCreateInput,
	now = new Date()
): Promise<PlayerContractCreateResult> {
	const standing = await standingOf(userId, now);
	const gates = standing ? authorReasons(standing) : ["Profile not found."];
	if (!standing || gates.length > 0) {
		throw new PlayerContractError(
			403,
			"PLAYER_CONTRACT_NOT_ELIGIBLE",
			gates[0] ?? "You cannot post a job.",
			{ reasons: gates }
		);
	}
	const text = cleanContractText(input);
	const tasks = await buildTasks(input.tasks, input.runLimitHours);
	const cost = playerContractCost(input.rewardCents, input.slots);
	if (cost.poolCents > L.poolMaxCents) {
		throw contractInvalid(
			`The pool is over the ${usd(L.poolMaxCents)} limit per job.`,
			"slots"
		);
	}
	const authorId = new mongoose.Types.ObjectId(userId);
	const authorName = authorDisplayName(standing.name);
	const created = await withTransaction(async (session) => {
		await PlayerContractAuthorModel.updateOne(
			{ userId: authorId },
			{ $inc: { rev: 1 } },
			{ session, upsert: true }
		);
		const open = await PlayerContractModel.countDocuments(
			{ authorId, status: { $in: [...OPEN] } },
			{ session }
		);
		if (open >= L.maxOpenPerAuthor) {
			throw new PlayerContractError(
				409,
				"PLAYER_CONTRACT_OPEN_LIMIT",
				`You already have ${L.maxOpenPerAuthor} open jobs. Wait for one to end or cancel one.`
			);
		}
		const today = await fundedToday(authorId, now, session);
		if (today + cost.poolCents > L.dailyFundedMaxCents) {
			throw new PlayerContractError(
				409,
				"PLAYER_CONTRACT_DAILY_LIMIT",
				`You can fund at most ${usd(L.dailyFundedMaxCents)} of jobs per day (UTC). ${usd(Math.max(0, L.dailyFundedMaxCents - today))} is left today.`
			);
		}
		const [contract] = await ContractModel.create(
			[
				{
					chance: 0,
					description: text.description,
					enabled: false,
					expireSeconds: 0,
					kind: "player",
					maxQuantity: 0,
					name: text.name,
				},
			],
			{ session }
		);
		if (!contract) {
			throw new Error("player contract: Contract insert failed");
		}
		await GameContractMetaModel.create(
			[
				{
					author: authorName,
					contractId: contract._id,
					level: 0,
					scoreGoal: 0,
					timeLimitSeconds: input.runLimitHours * 3600,
				},
			],
			{ session }
		);
		await ContractTaskModel.insertMany(
			tasks.map((t) => ({ ...t, contractId: contract._id, progress: 0 })),
			{ session }
		);
		const pcId = new mongoose.Types.ObjectId();
		const balance = await fundContract(authorId, pcId, cost, session);
		await PlayerContractModel.create(
			[
				{
					_id: pcId,
					authorId,
					authorName,
					authorSteamId: standing.steamId,
					contractId: contract._id,
					createdAt: now,
					description: text.description,
					durationDays: input.durationDays,
					escrowCents: cost.poolCents,
					feeCents: cost.feeCents,
					name: text.name,
					poolCents: cost.poolCents,
					rewardCents: input.rewardCents,
					runLimitHours: input.runLimitHours,
					slots: input.slots,
					status: "pending",
				},
			],
			{ session }
		);
		if (await isTrustedAuthor(authorId, now, session)) {
			await goLive(pcId, now, session);
		}
		return { balance, pcId };
	});
	const pc = await PlayerContractModel.findById(created.pcId).lean();
	if (!pc) {
		throw new Error("player contract: missing after create");
	}
	const [contract] = await toSummaries([pc], now);
	return {
		balanceCents: created.balance,
		contract: contract as NonNullable<typeof contract>,
	};
}
