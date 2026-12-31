// Class contract ranks (S Class to 100 Year Quest): the staff-tuned ladder
// (`ContractRankRule`, defaults in `@hype/contracts/contract-ranks`), what a
// player has finished per rank, and the gate `contracts.accept` applies to a
// class contract: the rank's player level and the finished contracts of the
// rank below. The hub reuses `rankLockFor` and `rankNeedsFor` for what it
// shows on a locked card. Seed content: ./rank-contracts-seed.ts.
import {
	CLASS_TIERS,
	type ClassTier,
	noClears,
	RANK_DEFAULTS,
	RANK_NAMES,
	type RankClears,
	type RankNeed,
	type RankRules,
	rankLockReason,
	rankNeeds,
} from "@hype/contracts/contract-ranks";
import {
	ContractRankRuleModel,
	ContractRunModel,
	GameContractMetaModel,
	type mongoose,
} from "@hype/db";

import { logStaffAction, type StaffActor } from "../../admin/logs";
import { calculateLevel } from "../../core/level";
import type { EventCtx } from "../core/registry";
import { workshopContracts } from "./workshop-runs";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const opt = (session?: Session) => (session ? { session } : {});

const TIERS = new Set<string>(CLASS_TIERS);
const isTier = (value: unknown): value is ClassTier =>
	typeof value === "string" && TIERS.has(value);

/** The ladder in force: each rank's stored rule, else its default. */
export async function rankRules(session?: Session): Promise<RankRules> {
	const rows = await ContractRankRuleModel.find(
		{},
		{ clears: 1, minLevel: 1, tier: 1, timeLimitDays: 1 },
		opt(session)
	).lean();
	const rules: RankRules = { ...RANK_DEFAULTS };
	for (const row of rows) {
		if (isTier(row.tier)) {
			rules[row.tier] = {
				clears: row.clears,
				minLevel: row.minLevel,
				timeLimitDays: row.timeLimitDays,
			};
		}
	}
	return rules;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const describeRule = (tier: ClassTier, r: RankRules[ClassTier]) =>
	`${RANK_NAMES[tier].name} level ${r.minLevel}, ${count(r.clears, "clear")}, ${count(r.timeLimitDays, "day")}`;

/** Replaces the whole ladder (admin, audited with before and after). */
export async function updateRankRules(
	next: RankRules,
	actor: StaffActor,
	reason: string
): Promise<RankRules> {
	const before = await rankRules();
	const changed = CLASS_TIERS.filter(
		(tier) => JSON.stringify(before[tier]) !== JSON.stringify(next[tier])
	);
	if (changed.length === 0) {
		return before;
	}
	await ContractRankRuleModel.bulkWrite(
		changed.map((tier) => ({
			updateOne: {
				filter: { tier },
				update: { $set: { ...next[tier], tier } },
				upsert: true,
			},
		}))
	);
	await logStaffAction(
		actor,
		`changed the contract ranks: ${changed
			.map(
				(tier) =>
					`${describeRule(tier, before[tier])} → ${describeRule(tier, next[tier])}`
			)
			.join("; ")} (${reason})`
	);
	return await rankRules();
}

/**
 * Contracts the player finished (every task done, claimed or not), counted
 * per class rank, and job contracts (legacy runs have no category: job).
 * Side contracts and workshop contracts (written by a player) never count.
 */
export async function rankClears(
	userId: Id,
	session?: Session
): Promise<RankClears> {
	const rows = await ContractRunModel.aggregate<{
		_id: { category: string | null; contractId: Id };
		n: number;
	}>(
		[
			{ $match: { completedAt: { $ne: null }, userId } },
			{
				$group: {
					_id: { category: "$category", contractId: "$contractId" },
					n: { $sum: 1 },
				},
			},
		],
		opt(session)
	);
	const clears = noClears();
	const classRows = rows.filter((r) => r._id.category === "class");
	const jobRows = rows.filter(
		(r) => r._id.category === "job" || !r._id.category
	);
	const workshop = await workshopContracts(
		jobRows.map((r) => r._id.contractId),
		session
	);
	for (const r of jobRows) {
		if (!workshop.has(String(r._id.contractId))) {
			clears.job += r.n;
		}
	}
	if (classRows.length === 0) {
		return clears;
	}
	const metas = await GameContractMetaModel.find(
		{ contractId: { $in: classRows.map((r) => r._id.contractId) } },
		{ contractId: 1, tier: 1 },
		opt(session)
	).lean();
	const tierOf = new Map(metas.map((m) => [String(m.contractId), m.tier]));
	for (const r of classRows) {
		const tier = tierOf.get(String(r._id.contractId));
		if (isTier(tier)) {
			clears[tier] += r.n;
		}
	}
	return clears;
}

export interface RankedContract {
	category: string;
	minLevel: number;
	tier: ClassTier | null;
}

export interface RankViewer {
	clears: RankClears;
	level: number;
	rules: RankRules;
}

/** Everything the rank gate needs about one player, in three reads. */
export async function rankViewer(
	userId: Id,
	score: number,
	session?: Session
): Promise<RankViewer> {
	const [rules, clears] = await Promise.all([
		rankRules(session),
		rankClears(userId, session),
	]);
	return { clears, level: calculateLevel(Math.max(0, score)), rules };
}

/** Why the viewer cannot take this contract because of its rank, or null. */
export function rankLockFor(
	contract: RankedContract,
	viewer: RankViewer
): string | null {
	if (contract.category !== "class" || !contract.tier) {
		return null;
	}
	return rankLockReason(contract.tier, viewer.rules[contract.tier], {
		clears: viewer.clears,
		contractMinLevel: contract.minLevel,
		level: viewer.level,
	});
}

/** What this contract's rank asks of the viewer, met or not ([]: no rank). */
export function rankNeedsFor(
	contract: RankedContract,
	viewer: RankViewer
): RankNeed[] {
	if (contract.category !== "class" || !contract.tier) {
		return [];
	}
	return rankNeeds(contract.tier, viewer.rules[contract.tier], {
		clears: viewer.clears,
		contractMinLevel: contract.minLevel,
		level: viewer.level,
	});
}

/** `contracts.accept` gate for class contracts (`RANK_LOCKED`). */
export async function checkRankGate(
	ctx: EventCtx,
	userId: Id,
	contract: RankedContract
): Promise<void> {
	if (contract.category !== "class" || !contract.tier) {
		return;
	}
	const viewer = await rankViewer(userId, ctx.profile?.score ?? 0, ctx.session);
	const reason = rankLockFor(contract, viewer);
	if (reason) {
		ctx.reject("RANK_LOCKED", reason);
	}
}
