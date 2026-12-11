// Explicit DTOs of player contracts (packages/contracts player-contracts.ts):
// summaries with their tasks, author and slots left, and the money ledger
// shown to the author and staff only.
import type {
	PlayerContractClass,
	PlayerContractLedger,
	PlayerContractStatus,
	PlayerContractSummary,
	PlayerContractTask,
	PlayerContractTeam,
} from "@hype/contracts/player-contracts";
import {
	isPlayerContractLawCode,
	PLAYER_CONTRACT_CLASSES,
	PLAYER_CONTRACT_LAW,
	PLAYER_CONTRACT_TEAMS,
} from "@hype/contracts/player-contracts";
import type { mongoose, PlayerContract } from "@hype/db";
import { ContractOfferModel, ContractTaskModel, ProfileModel } from "@hype/db";

export type PlayerContractDoc = PlayerContract & {
	_id: mongoose.Types.ObjectId;
	createdAt?: Date;
};

const strings = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];

function toTask(t: {
	data?: unknown;
	description?: string | null;
	goal?: number | null;
}): PlayerContractTask {
	const data = (t.data ?? {}) as Record<string, unknown>;
	const code = typeof data.code === "string" ? data.code : "";
	return {
		classes: strings(data.classes).filter((c): c is PlayerContractClass =>
			(PLAYER_CONTRACT_CLASSES as readonly string[]).includes(c)
		),
		code,
		gamemodes: strings(data.gamemodes),
		goal: t.goal ?? 0,
		label: isPlayerContractLawCode(code)
			? PLAYER_CONTRACT_LAW[code].label
			: code,
		maps: strings(data.maps),
		name: t.description ?? "",
		teams: strings(data.teams).filter((c): c is PlayerContractTeam =>
			(PLAYER_CONTRACT_TEAMS as readonly string[]).includes(c)
		),
	};
}

export function toLedger(pc: PlayerContractDoc): PlayerContractLedger {
	return {
		escrowCents: pc.escrowCents,
		feeCents: pc.feeCents,
		paidCents: pc.paidCents ?? 0,
		poolCents: pc.poolCents,
		refundedCents: (pc.refundedCents ?? 0) + (pc.feeRefundedCents ?? 0),
	};
}

/** Summaries of `pcs` (same order), with tasks, author and slots left. */
export async function toSummaries(
	pcs: PlayerContractDoc[],
	now: Date
): Promise<PlayerContractSummary[]> {
	if (pcs.length === 0) {
		return [];
	}
	const contractIds = pcs.map((p) => p.contractId);
	const [tasks, offers, authors] = await Promise.all([
		ContractTaskModel.find(
			{ contractId: { $in: contractIds }, runId: null },
			{ contractId: 1, data: 1, description: 1, goal: 1 }
		)
			.sort({ description: 1, _id: 1 })
			.lean(),
		ContractOfferModel.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
			{ $match: { contractId: { $in: contractIds }, expiresAt: { $gt: now } } },
			{ $group: { _id: "$contractId", n: { $sum: 1 } } },
		]),
		ProfileModel.find(
			{ userId: { $in: pcs.map((p) => p.authorId) } },
			{ avatar: 1, name: 1, steamId: 1, userId: 1 }
		).lean(),
	]);
	const offersBy = new Map(offers.map((o) => [String(o._id), o.n]));
	const authorBy = new Map(authors.map((a) => [String(a.userId), a]));
	return pcs.map((pc) => {
		const author = authorBy.get(String(pc.authorId));
		const status = pc.status as PlayerContractStatus;
		let slotsLeft = 0;
		if (status === "live") {
			slotsLeft = offersBy.get(String(pc.contractId)) ?? 0;
		} else if (status === "pending") {
			slotsLeft = pc.slots;
		}
		return {
			author: {
				avatar: author?.avatar ?? "",
				name: author?.name || pc.authorName || "Player",
				steamId: author?.steamId ?? pc.authorSteamId,
			},
			completions: pc.completions ?? 0,
			createdAt: (pc.createdAt ?? now).toISOString(),
			description: pc.description ?? "",
			endsAt: pc.endsAt ? pc.endsAt.toISOString() : null,
			id: String(pc._id),
			name: pc.name,
			rewardCents: pc.rewardCents,
			runLimitHours: pc.runLimitHours,
			slots: pc.slots,
			slotsLeft,
			status,
			tasks: tasks
				.filter((t) => String(t.contractId) === String(pc.contractId))
				.map(toTask),
		};
	});
}
