// What the ConTracker shows as the reward of a player contract. A player
// contract has no GameContractReward rows (turning them in would go through
// the reward kernel, which mints): the view is built from the escrowed
// per-completion reward, in the same shape as the legacy credits display item
// (2301), so titan-contracts prints it like any other credits reward. The
// reward items (#1496) follow it, in the shape of a staff contract's items, and
// then the bonus steps with credits of their own (#1795), one line each.
import { type mongoose, PlayerContractModel, StoreItemModel } from "@hype/db";
import type { RewardView } from "@hype/game-contract";

import type { Reader } from "../../lib/read-ahead";
import { rewardLabel } from "../challenges/rules";
import {
	type ItemLean,
	LEGACY_REWARD_IDS,
	type RewardRow,
	resolveRewardLists,
	resolveRewards,
} from "../game/challenges-contracts/rewards";
import { bonusCentsOf, stepDone } from "../game/challenges-contracts/steps";
import { type PlayerJobRow, playerJobRows } from "./job-rows";

type Session = mongoose.ClientSession | undefined;

interface CreditsItem {
	_id: mongoose.Types.ObjectId;
	legacyId?: unknown;
	name?: string | null;
	quality?: string | null;
}

/** The display item that stands for credits. */
const creditsItem = (session?: Session): Promise<CreditsItem | null> =>
	StoreItemModel.findOne(
		{ legacyId: LEGACY_REWARD_IDS.credits, type: "Display" },
		{ legacyId: 1, name: 1, quality: 1 },
		session ? { session } : {}
	)
		.lean<CreditsItem>()
		.exec();

/** The same as rows, for a read that begins before a job needs it. */
export async function creditsItemRows(): Promise<CreditsItem[]> {
	const item = await creditsItem();
	return item ? [item] : [];
}

function creditsViewOf(
	item: CreditsItem | null,
	rewardCents: number
): RewardView {
	const quantity = Math.floor(rewardCents / 100);
	const name = item?.name || "Credits";
	return {
		itemId: item ? String(item._id) : null,
		kind: "credits",
		label: rewardLabel({
			legacyItemId: LEGACY_REWARD_IDS.credits,
			name,
			quality: item?.quality ?? "",
			quantity,
			type: "Display",
		}),
		name,
		quality: item?.quality ?? "",
		quantity,
	};
}

/** Credits view of `rewardCents` (whole dollars, as the display item counts them). */
export const creditsRewardView = async (
	rewardCents: number,
	session?: Session
): Promise<RewardView> =>
	creditsViewOf(await creditsItem(session), rewardCents);

type StepRow = Parameters<typeof stepDone>[0];

/**
 * A line for every bonus step that pays credits. On an offer "Bonus: 5
 * Credits"; on a run a player holds it says whether the bonus is done, so the
 * ConTracker shows what a turn-in now would miss, right above its button.
 */
export async function bonusRewardViews(
	tasks: readonly StepRow[],
	of: "offer" | "run"
): Promise<RewardView[]> {
	const paying = tasks.filter((t) => bonusCentsOf(t) > 0);
	return await Promise.all(
		paying.map(async (t) => {
			const view = await creditsRewardView(bonusCentsOf(t));
			let word = "Bonus";
			if (of === "run") {
				word = stepDone(t) ? "Bonus done" : "Bonus not done";
			}
			// The display item has no number for a single one.
			const pays = view.quantity === 1 ? "1 Credit" : view.label;
			return { ...view, label: `${word}: ${pays}` };
		})
	);
}

const itemRows = (rows?: Iterable<RewardRow> | null): RewardRow[] =>
	Array.from(rows ?? [], ({ itemId, quantity }) => ({ itemId, quantity }));

/** Reward views of the player contract behind `contractId` (empty: not one). */
export async function playerRewardViews(
	contractId: mongoose.Types.ObjectId,
	session?: Session
): Promise<RewardView[]> {
	const pc = await PlayerContractModel.findOne(
		{ contractId },
		{ itemRewards: 1, rewardCents: 1 },
		session ? { session } : {}
	).lean();
	if (!pc) {
		return [];
	}
	const items = await resolveRewards(itemRows(pc.itemRewards), session);
	return [
		...(pc.rewardCents > 0
			? [await creditsRewardView(pc.rewardCents, session)]
			: []),
		...items.map((r) => r.view),
	];
}

/** What the caller of `playerRewardLists` reads itself. */
export interface JobPayReads {
	/** Asked for by the legacy id of the item. */
	credits?: Reader<CreditsItem>;
	items?: Reader<ItemLean>;
}

/**
 * `playerRewardViews` of the player contracts among `contractIds`, by contract
 * id, with the pictures of their items: the same reads for one as for many.
 * `reading`: their rows, when they are on their way.
 */
export async function playerRewardLists(
	contractIds: readonly mongoose.Types.ObjectId[],
	reading: Promise<PlayerJobRow[]> = playerJobRows(contractIds),
	reads: JobPayReads = {}
): Promise<{
	images: Map<string, string>;
	rewards: Map<string, RewardView[]>;
}> {
	const jobs = await reading;
	const paysCredits = jobs.some((pc) => pc.rewardCents > 0);
	const [items, [credits = null]] = await Promise.all([
		resolveRewardLists(
			new Map(
				jobs.map((pc) => [String(pc.contractId), itemRows(pc.itemRewards)])
			),
			reads.items
		),
		paysCredits
			? (reads.credits?.([String(LEGACY_REWARD_IDS.credits)]) ??
				creditsItemRows())
			: [],
	]);
	return {
		images: new Map(
			[...items.values()]
				.flat()
				.map(({ item }) => [String(item._id), item.image ?? ""])
		),
		rewards: new Map(
			jobs.map((pc) => {
				const id = String(pc.contractId);
				return [
					id,
					[
						...(pc.rewardCents > 0
							? [creditsViewOf(credits, pc.rewardCents)]
							: []),
						...(items.get(id) ?? []).map((r) => r.view),
					],
				];
			})
		),
	};
}
