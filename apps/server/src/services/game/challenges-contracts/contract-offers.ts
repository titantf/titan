// The contract board: live offers grouped by contract (ConTracker menus and
// the contracts hub) and the offer a `contracts.accept` takes.
import { rankRequirement } from "@hype/contracts/contract-ranks";
import {
	ContractOfferModel,
	ContractTaskModel,
	LawModuleModel,
	mongoose,
} from "@hype/db";
import type {
	ContractOfferDetail,
	ContractOffers,
	contractsAccept,
} from "@hype/game-contract";
import type { z } from "zod";

import { SPECIAL_ROBOT_MODULES } from "../../challenges/special-robots";
import { bonusRewardViews } from "../../player-contracts/rewards";
import type { EventCtx } from "../core/registry";
import { moduleCodes, unix } from "./caps";
import {
	type ContractInfo,
	contractInfos,
	rewardViewsOf,
	tasksOf,
} from "./contract-info";
import { gameFit, serverModes } from "./game-fit";
import { rankRules } from "./ranks";
import { taskObjectives } from "./task-objective";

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
		...(info.acceptSound ? { acceptSound: info.acceptSound } : {}),
		author: info.author,
		available: g.available,
		category: info.category,
		contractId: String(info.id),
		description: info.description,
		...(info.entryFee ? { entryFee: info.entryFee } : {}),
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

/**
 * The contracts of `ids` a server of these tags never offers: they ask for a
 * special robot that does not visit its mode (#1715). A server whose tags name
 * no mode offers all.
 */
async function robotJobsElsewhere(
	ids: Id[],
	tags: readonly string[]
): Promise<ReadonlySet<string>> {
	const modes = serverModes(tags);
	const absent = SPECIAL_ROBOT_MODULES.filter(
		(code) => gameFit({ v: 1 }, code, modes) === "elsewhere"
	);
	if (absent.length === 0 || ids.length === 0) {
		return new Set();
	}
	const modules = await LawModuleModel.find(
		{ code: { $in: absent } },
		{ _id: 1 }
	).lean();
	const found = await ContractTaskModel.distinct("contractId", {
		contractId: { $in: ids },
		lawModuleId: { $in: modules.map((row) => row._id as Id) },
		runId: null,
	});
	return new Set(found.map(String));
}

/**
 * Live offers grouped by contract (legacy contracker_limited.sp ordering).
 * playerJobs: false leaves workshop contracts (player jobs) out, for a server
 * that may not take them (./player-jobs.ts `playerJobsAllowed`, #1174).
 * tags: of the calling server; none leaves nothing out.
 */
export async function contractOffers(
	now = new Date(),
	playerJobs = true,
	tags: readonly string[] = []
): Promise<ContractOffers> {
	const groups = await liveOfferGroups(now);
	const ids = [...groups.values()].map((g) => g.contractId);
	const [infos, goals, elsewhere] = await Promise.all([
		contractInfos(ids, undefined, true),
		taskGoals(ids),
		robotJobsElsewhere(ids, tags),
	]);
	const offers = [...groups.values()]
		.filter((g) => !elsewhere.has(String(g.contractId)))
		.flatMap((g) => {
			const info = infos.get(String(g.contractId));
			return info && (playerJobs || !info.player)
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
	now = new Date(),
	playerJobs = true,
	tags: readonly string[] = []
): Promise<ContractOfferDetail | null> {
	const id = new mongoose.Types.ObjectId(contractId);
	const group = (await liveOfferGroups(now, id)).get(contractId);
	if (!group) {
		return null;
	}
	const info = (await contractInfos([id], undefined, true)).get(contractId);
	if (!info || (info.player && !playerJobs)) {
		return null;
	}
	if ((await robotJobsElsewhere([id], tags)).size > 0) {
		return null;
	}
	const ranked = info.category === "class" && info.tier ? info.tier : null;
	const [templates, rewards, rules] = await Promise.all([
		tasksOf({ contractId: id, runId: null }),
		rewardViewsOf(info),
		ranked ? rankRules() : null,
	]);
	const bonuses = info.player ? await bonusRewardViews(templates, "offer") : [];
	const modules = await moduleCodes(templates.map((t) => t.lawModuleId));
	const names = await taskObjectives(
		templates,
		modules,
		info.scoreGoal > 0 ? "score" : "tasks"
	);
	const goal = templates.reduce((n, t) => n + Math.max(0, t.goal ?? 0), 0);
	return {
		...summary(group, info, goal),
		rankRequirement:
			ranked && rules
				? rankRequirement(ranked, rules[ranked], info.minLevel)
				: null,
		rewards: [...rewards, ...bonuses],
		tasks: templates.map((t, i) => ({
			goal: Math.max(0, Math.floor(t.goal ?? 0)),
			name: names[i] ?? "",
		})),
	};
}
