// What the contract cards of the hub show besides the contract itself: its
// campaign pack, rewards with pictures, task rules and guild. Shared by the
// runs a player holds and the board (./hub-runs.ts).
import { bannerImage } from "@hype/contracts/challenges";
import type { HubContract } from "@hype/contracts/contracts-hub";
import { contractWords } from "@hype/contracts/law-words";
import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	type mongoose,
} from "@hype/db";
import type { RewardView } from "@hype/game-contract";

import {
	type ContractInfo,
	contractRewardLists,
	type TaskRow,
} from "../../game/challenges-contracts/contract-info";
import type { GuildPick } from "../../guilds/guild-picks";
import type { PlayerJobRow } from "../../player-contracts/job-rows";
import { playerRewardLists } from "../../player-contracts/rewards";
import { type TaskRules, taskRules } from "./hub-tasks";

type Id = mongoose.Types.ObjectId;

export interface Lookups extends TaskRules {
	/** The campaign packs behind the contracts (#1627), by set id. */
	campaigns: Map<string, NonNullable<HubContract["campaign"]>>;
	/** The viewer's side-contract author: their own guild (#980). */
	guildAuthor: string;
	/** What the viewer's guild picked this week (#797), by contract id. */
	guildPicks: ReadonlySet<string>;
	images: Map<string, string>;
	rewards: Map<string, RewardView[]>;
}

interface CampaignRow {
	_id: Id;
	/** Its group, for the picture: one row, or none when it is gone. */
	category: { banner?: string | null }[];
	image?: string | null;
	name?: string | null;
}

/**
 * Name and picture of the campaign packs these contracts stand for: the packs
 * with their groups in one read (#3182).
 */
async function campaignsOf(
	infos: ReadonlyMap<string, ContractInfo>
): Promise<Lookups["campaigns"]> {
	const ids = [...infos.values()].flatMap((i) => i.campaignSetId ?? []);
	if (ids.length === 0) {
		return new Map();
	}
	const sets = await ChallengeSetModel.aggregate<CampaignRow>([
		{ $match: { _id: { $in: ids } } },
		{
			$lookup: {
				as: "category",
				foreignField: "_id",
				from: ChallengeCategoryModel.collection.name,
				localField: "categoryId",
				pipeline: [{ $project: { banner: 1 } }],
			},
		},
		{ $project: { category: 1, image: 1, name: 1 } },
	]);
	return new Map(
		sets.map((s) => {
			const setId = String(s._id);
			const banner = s.category[0]?.banner ?? "";
			return [
				setId,
				{
					image: s.image || bannerImage(banner),
					name: contractWords(s.name ?? ""),
					setId,
				},
			];
		})
	);
}

/**
 * What the Workshop contracts among these pay. They have no reward rows
 * (`contractRewardLists`): their author's pot pays, as the game shows it. The
 * read needs only the ids, so it does not wait for the contracts (#3182).
 */
async function workshopRewards(
	contractIds: readonly Id[],
	reading: CardReads["infos"],
	jobs: CardReads["jobs"]
): Promise<Pick<Lookups, "images" | "rewards">> {
	const [{ images, rewards }, infos] = await Promise.all([
		playerRewardLists(contractIds, jobs),
		reading,
	]);
	const workshop = [...infos].filter(([, info]) => info.player);
	return {
		images,
		rewards: new Map(workshop.map(([id]) => [id, rewards.get(id) ?? []])),
	};
}

/** The reads the cards start from; `cardData` waits for each on its own. */
interface CardReads {
	/** The viewer's side-contract author (`HubShared`). */
	guildAuthor: Promise<string>;
	infos: Promise<Map<string, ContractInfo>>;
	/** The player jobs among the contracts, when somebody else needs them too. */
	jobs?: Promise<PlayerJobRow[]>;
	picks: GuildPick[] | Promise<GuildPick[]>;
	/** By run or by contract (`tasksByOwner`). */
	tasks: Promise<Map<string, TaskRow[]>>;
}

interface CardData {
	infos: Map<string, ContractInfo>;
	look: Lookups;
	tasks: Map<string, TaskRow[]>;
}

/**
 * The contracts and tasks of some cards with all that they show. A read
 * starts as soon as what it needs is there, not after all others (#1459).
 */
export async function cardData(
	contractIds: readonly Id[],
	reads: CardReads
): Promise<CardData> {
	const unique = [
		...new Map(contractIds.map((id) => [String(id), id])).values(),
	];
	const [
		infos,
		tasks,
		picks,
		campaigns,
		rewardLists,
		workshop,
		rules,
		guildAuthor,
	] = await Promise.all([
		reads.infos,
		reads.tasks,
		reads.picks,
		reads.infos.then(campaignsOf),
		contractRewardLists(unique),
		workshopRewards(unique, reads.infos, reads.jobs),
		reads.tasks.then((rows) => taskRules([...rows.values()].flat())),
		reads.guildAuthor,
	]);
	const rewards = new Map([
		...[...rewardLists].map(
			([id, list]) => [id, list.map((r) => r.view)] as const
		),
		...workshop.rewards,
	]);
	const images = new Map([
		...[...rewardLists.values()]
			.flat()
			.map(({ item }) => [String(item._id), item.image ?? ""] as const),
		...workshop.images,
	]);
	const look: Lookups = {
		...rules,
		campaigns,
		guildAuthor,
		guildPicks: new Set(picks.map((p) => String(p.contractId))),
		images,
		rewards,
	};
	return { infos, look, tasks };
}
