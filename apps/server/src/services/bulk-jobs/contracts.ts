// Bulk job "contracts" (Claim all): every finished run is turned in by the
// same game handler as a single claim (progression/hub/hub-actions.ts), which
// pays a run once, whoever asks and how often.
import type { HubReward } from "@hype/contracts/contracts-hub";
import { DomainError } from "@hype/contracts/errors";
import { mongoose, StoreItemModel } from "@hype/db";

import { applyTurnIn } from "../game/challenges-contracts/contracts";
import { SiteActionError, siteCtxIn } from "../game/core/site-ctx";
import { toItemDefView } from "../inventory/catalog";
import type { StoreItemDoc } from "../inventory/items";
import { hubRewardsOf, itemImages } from "../progression/hub/hub-parts";
import { nextOfList } from "./pick";
import type {
	BulkGain,
	BulkHandler,
	BulkJobRow,
	ObjectId,
	Session,
} from "./types";

/** Turns one run in, inside the group's transaction. */
async function turnIn(
	userId: ObjectId,
	runId: string,
	session: Session
): Promise<{ rewards: HubReward[]; unpaid: string[] }> {
	const ctx = await siteCtxIn(
		{
			ledgerRef: {
				id: new mongoose.Types.ObjectId(runId),
				type: "ContractRun",
			},
			type: "site.contracts.turnIn",
			userId,
		},
		session
	);
	if (!ctx) {
		throw new SiteActionError(404, "PROFILE_NOT_FOUND", "No profile");
	}
	const { name, rewards, unpaid } = await applyTurnIn(ctx, { runId });
	return {
		rewards: hubRewardsOf(rewards, await itemImages(rewards)),
		unpaid: unpaid ? [`${name}: ${unpaid}`] : [],
	};
}

const rewardKey = ({ item, kind }: HubReward) =>
	[kind, item?.id, item?.name, item?.quality].join("|");

/** Adds up what is the same: "300 credits", not three rows of 100. */
function addRewards(
	sum: readonly HubReward[],
	more: readonly HubReward[]
): HubReward[] {
	const rows = new Map(sum.map((reward) => [rewardKey(reward), reward]));
	for (const reward of more) {
		const key = rewardKey(reward);
		const amount = (rows.get(key)?.amount ?? 0) + reward.amount;
		rows.set(key, { ...reward, amount });
	}
	return [...rows.values()];
}

const rewardsSoFar = ({ detail }: BulkJobRow): HubReward[] =>
	detail?.kind === "contracts" ? detail.rewards : [];

const unpaidSoFar = ({ detail }: BulkJobRow): string[] =>
	(detail?.kind === "contracts" ? detail.unpaid : undefined) ?? [];

/** The rewards that are items, for the drops list. */
async function itemGains(
	rewards: readonly HubReward[],
	session: Session
): Promise<BulkGain[]> {
	const counts = new Map<string, number>();
	for (const { amount, item } of rewards) {
		if (item?.id) {
			counts.set(item.id, (counts.get(item.id) ?? 0) + amount);
		}
	}
	if (counts.size === 0) {
		return [];
	}
	const items = await StoreItemModel.find(
		{ _id: { $in: [...counts.keys()] } },
		null,
		{ session }
	).lean<StoreItemDoc[]>();
	return items.map((item) => ({
		count: counts.get(String(item._id)) ?? 1,
		item: toItemDefView(item),
	}));
}

export const contractsHandler: BulkHandler = {
	// Each turn-in writes a lot (levels, ledger, items) and stays on its own.
	groupSize: 1,
	paid: false,
	picker: () => (job, want) => Promise.resolve(nextOfList(job, want)),
	// A refusal of the game (already claimed, not finished); 5xx is trouble.
	refused: (error): error is DomainError =>
		error instanceof DomainError && error.status < 500,
	async work(job, _owner, runIds, session) {
		const rewards: HubReward[] = [];
		const unpaid = [...unpaidSoFar(job)];
		for (const runId of runIds) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
			const paid = await turnIn(job.userId, runId, session);
			rewards.push(...paid.rewards);
			unpaid.push(...paid.unpaid);
		}
		return {
			detail: {
				kind: "contracts",
				rewards: addRewards(rewardsSoFar(job), rewards),
				...(unpaid.length > 0 ? { unpaid } : {}),
			},
			gains: await itemGains(rewards, session),
		};
	},
};
