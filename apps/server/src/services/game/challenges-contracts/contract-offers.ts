// The contract board: live offers grouped by contract (ConTracker menus and
// the contracts hub) and the offer a `contracts.accept` takes.
import { rankRequirement } from "@hype/contracts/contract-ranks";
import { ContractOfferModel, ContractTaskModel, mongoose } from "@hype/db";
import type {
	ContractOfferDetail,
	ContractOffers,
	contractsAccept,
} from "@hype/game-contract";
import type { z } from "zod";

import type { EventCtx } from "../core/registry";
import { unix } from "./caps";
import type { ContractInfo } from "./contract-info";
import { contractInfos, rewardViewsOf, tasksOf } from "./contract-info";
import { rankRules } from "./ranks";

type Id = mongoose.Types.ObjectId;

/** The chosen offer, or another live offer of the same contract when it is gone. */
export async function takeOffer(
	ctx: EventCtx,
	payload: z.infer<(typeof contractsAccept)["payload"]>
) {
	const live = { expiresAt: { $gt: ctx.occurredAt } };
	const offer = await ContractOfferModel.findOneAndDelete(
		{ _id: payload.offerId, ...live },
		{ session: ctx.session }
	).lean();
	if (offer || !payload.contractId) {
		return offer;
	}
	// The chosen offer was claimed by someone else: take another one of the contract.
	return await ContractOfferModel.findOneAndDelete(
		{ contractId: payload.contractId, ...live },
		{ session: ctx.session, sort: { expiresAt: 1, _id: 1 } }
	).lean();
}

export interface OfferGroup {
	available: number;
	contractId: Id;
	/** The soonest live offer's expiry. */
	expiresAt: Date;
	offerId: Id;
}

export async function liveOfferGroups(now: Date, contractId?: Id) {
	const offers = await ContractOfferModel.find(
		{ expiresAt: { $gt: now }, ...(contractId ? { contractId } : {}) },
		{ contractId: 1, expiresAt: 1 }
	)
		.sort({ expiresAt: 1, _id: 1 })
		.lean();
	const groups = new Map<string, OfferGroup>();
	for (const o of offers) {
		const g = groups.get(String(o.contractId));
		if (g) {
			g.available += 1;
		} else {
			groups.set(String(o.contractId), {
				available: 1,
				contractId: o.contractId,
				expiresAt: o.expiresAt,
				offerId: o._id,
			});
		}
	}
	return groups;
}

async function taskGoals(contractIds: Id[]) {
	const rows = await ContractTaskModel.find(
		{ contractId: { $in: contractIds }, runId: null },
		{ contractId: 1, goal: 1 }
	).lean();
	const sums = new Map<string, number>();
	for (const r of rows) {
		const k = String(r.contractId);
		sums.set(k, (sums.get(k) ?? 0) + Math.max(0, r.goal ?? 0));
	}
	return sums;
}

function summary(g: OfferGroup, info: ContractInfo, taskGoal: number) {
	const kind: "score" | "tasks" = info.scoreGoal > 0 ? "score" : "tasks";
	return {
		author: info.author,
		available: g.available,
		category: info.category,
		contractId: String(info.id),
		description: info.description,
		expiresAt: unix(g.expiresAt),
		goal: kind === "score" ? info.scoreGoal : taskGoal,
		kind,
		level: info.level,
		minLevel: info.minLevel,
		name: info.name,
		offerId: String(g.offerId),
		tier: info.tier,
		timeLimit: info.timeLimit,
	};
}

/** Live offers grouped by contract (legacy contracker_limited.sp ordering). */
export async function contractOffers(
	now = new Date()
): Promise<ContractOffers> {
	const groups = await liveOfferGroups(now);
	const ids = [...groups.values()].map((g) => g.contractId);
	const [infos, goals] = await Promise.all([
		contractInfos(ids, undefined, true),
		taskGoals(ids),
	]);
	const offers = [...groups.values()]
		.flatMap((g) => {
			const info = infos.get(String(g.contractId));
			return info
				? [summary(g, info, goals.get(String(g.contractId)) ?? 0)]
				: [];
		})
		.sort(
			(a, b) =>
				a.expiresAt - b.expiresAt ||
				a.level - b.level ||
				b.available - a.available ||
				a.name.localeCompare(b.name) ||
				a.contractId.localeCompare(b.contractId)
		);
	const byAuthor = new Map<string, number>();
	for (const o of offers) {
		byAuthor.set(o.author, (byAuthor.get(o.author) ?? 0) + o.available);
	}
	return {
		authors: [...byAuthor]
			.map(([author, count]) => ({ author, count }))
			.sort((a, b) => b.count - a.count || a.author.localeCompare(b.author)),
		offers,
		total: offers.reduce((n, o) => n + o.available, 0),
	};
}

/** One offered contract with its objectives and rewards (null when not offered). */
export async function contractOfferDetail(
	contractId: string,
	now = new Date()
): Promise<ContractOfferDetail | null> {
	const id = new mongoose.Types.ObjectId(contractId);
	const group = (await liveOfferGroups(now, id)).get(contractId);
	if (!group) {
		return null;
	}
	const info = (await contractInfos([id], undefined, true)).get(contractId);
	if (!info) {
		return null;
	}
	const ranked = info.category === "class" && info.tier ? info.tier : null;
	const [templates, rewards, rules] = await Promise.all([
		tasksOf({ contractId: id, runId: null }),
		rewardViewsOf(info),
		ranked ? rankRules() : null,
	]);
	const goal = templates.reduce((n, t) => n + Math.max(0, t.goal ?? 0), 0);
	return {
		...summary(group, info, goal),
		rankRequirement:
			ranked && rules
				? rankRequirement(ranked, rules[ranked], info.minLevel)
				: null,
		rewards,
		tasks: templates.map((t) => ({
			goal: Math.max(0, Math.floor(t.goal ?? 0)),
			name: t.description ?? "",
		})),
	};
}
