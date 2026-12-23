// Staff tooling for quests, campaigns and contracts: queries, writes and the
// explicit wire DTOs (`id`, never `__v`). `_id` is kept as a deprecated alias
// of `id` until 2027-01-31 (90-day client window, docs/CONVENTIONS.md).

import { DomainError } from "@hype/contracts/errors";
import type {
	AdminCampaignDto,
	AdminCampaignRewardDto,
	AdminContractDto,
	AdminQuestDto,
	ProgressionAdminOverview,
} from "@hype/contracts/progression";
import {
	BattlepassRewardModel,
	CampaignModel,
	ContractModel,
	mongoose,
	QuestModel,
	STAFF_CONTRACT_FILTER,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { contractTaskCounts } from "./contract-templates";

type Id = mongoose.Types.ObjectId | string;

export class ProgressionAdminError extends DomainError {
	declare readonly status: 400 | 404 | 409;
	constructor(
		status: ProgressionAdminError["status"],
		code: string,
		message?: string,
		options?: { cause?: unknown }
	) {
		super(status, code, message, undefined, options);
		this.name = "ProgressionAdminError";
	}
}

interface QuestDoc {
	_id: Id;
	description?: string | null;
	enabled?: boolean | null;
	legacyId?: number | string | null;
	points?: number | null;
	reward?: number | null;
}

export function toQuestDto(q: QuestDoc): AdminQuestDto {
	const id = String(q._id);
	return {
		_id: id,
		description: q.description ?? "",
		enabled: q.enabled !== false,
		id,
		legacyId: q.legacyId ?? null,
		points: q.points ?? 0,
		reward: q.reward ?? 0,
	};
}

interface CampaignDoc {
	_id: Id;
	banner?: string | null;
	enabled?: boolean | null;
	/** Absent on the legacy campaign imported without dates (deathsignal). */
	endsAt?: Date | null;
	legacyId?: number | string | null;
	name: string;
	slug: string;
	startsAt?: Date | null;
}

export function toCampaignDto(c: CampaignDoc): AdminCampaignDto {
	const id = String(c._id);
	return {
		_id: id,
		banner: c.banner ?? "",
		enabled: c.enabled !== false,
		endsAt: isoOrNull(c.endsAt) ?? "",
		id,
		legacyId: c.legacyId ?? null,
		name: c.name,
		slug: c.slug,
		startsAt: isoOrNull(c.startsAt) ?? "",
	};
}

interface ContractDoc {
	_id: Id;
	acceptSound?: string | null;
	chance?: number | null;
	description?: string | null;
	enabled?: boolean | null;
	expireSeconds?: number | null;
	legacyId?: number | string | null;
	maxQuantity?: number | null;
	name?: string | null;
	season?: string | null;
}

export function toContractDto(
	c: ContractDoc,
	taskCount?: number
): AdminContractDto {
	const id = String(c._id);
	return {
		_id: id,
		acceptSound: c.acceptSound || null,
		chance: c.chance ?? 100,
		description: c.description ?? "",
		enabled: c.enabled !== false,
		expireSeconds: c.expireSeconds ?? 0,
		id,
		legacyId: c.legacyId ?? null,
		maxQuantity: c.maxQuantity ?? 0,
		name: c.name ?? "",
		season: c.season || null,
		...(taskCount === undefined ? {} : { taskCount }),
	};
}

export async function progressionAdminOverview(): Promise<ProgressionAdminOverview> {
	const [quests, campaigns, contracts] = await Promise.all([
		QuestModel.find({}).sort({ description: 1 }).limit(2000).lean<QuestDoc[]>(),
		CampaignModel.find({})
			.sort({ startsAt: -1 })
			.limit(500)
			.lean<CampaignDoc[]>(),
		// Player contracts are reviewed in /admin/progression/player-contracts.
		ContractModel.find(STAFF_CONTRACT_FILTER)
			.sort("name _id")
			.limit(500)
			.lean<ContractDoc[]>(),
	]);
	const taskCounts = await contractTaskCounts(contracts.map((x) => x._id));
	return {
		campaigns: campaigns.map(toCampaignDto),
		contracts: contracts.map((x) =>
			toContractDto(x, taskCounts.get(String(x._id)) ?? 0)
		),
		quests: quests.map(toQuestDto),
	};
}

const notFound = (what: string) =>
	new ProgressionAdminError(404, "NOT_FOUND", `${what} not found`);

/** A taken campaign slug is `409 SLUG_TAKEN` (unique index, no pre-check race). */
async function slugGuard<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is passed in the options argument
			throw new ProgressionAdminError(
				409,
				"SLUG_TAKEN",
				"Slug already in use",
				{
					cause: error,
				}
			);
		}
		throw error;
	}
}

export async function createQuest(
	input: Record<string, unknown>
): Promise<AdminQuestDto> {
	const quest = await QuestModel.create(input);
	return toQuestDto(quest);
}

export async function updateQuest(
	id: string,
	input: Record<string, unknown>
): Promise<AdminQuestDto> {
	const quest = await QuestModel.findByIdAndUpdate(
		id,
		{ $set: input },
		{ returnDocument: "after", runValidators: true }
	).lean<QuestDoc>();
	if (!quest) {
		throw notFound("Daily contract");
	}
	return toQuestDto(quest);
}

export function createCampaign(input: {
	endsAt: Date;
	startsAt: Date;
	[key: string]: unknown;
}): Promise<AdminCampaignDto> {
	if (input.endsAt < input.startsAt) {
		throw new ProgressionAdminError(
			400,
			"CAMPAIGN_ENDS_BEFORE_START",
			"Campaign must end after it starts"
		);
	}
	return slugGuard(async () =>
		toCampaignDto((await CampaignModel.create(input)) as CampaignDoc)
	);
}

export function updateCampaign(
	id: string,
	input: Record<string, unknown>
): Promise<AdminCampaignDto> {
	return slugGuard(async () => {
		const campaign = await CampaignModel.findByIdAndUpdate(
			id,
			{ $set: input },
			{ returnDocument: "after", runValidators: true }
		).lean<CampaignDoc>();
		if (!campaign) {
			throw notFound("Campaign");
		}
		return toCampaignDto(campaign);
	});
}

interface PopulatedItem {
	_id: Id;
	image?: string | null;
	name?: string | null;
	quality?: string | null;
}

interface RewardDoc {
	_id: Id;
	campaignId: Id;
	itemId: Id | PopulatedItem | null;
	level: number;
}

const isPopulated = (value: RewardDoc["itemId"]): value is PopulatedItem =>
	typeof value === "object" &&
	value !== null &&
	!(value instanceof mongoose.Types.ObjectId);

export async function campaignRewards(
	campaignId: string
): Promise<AdminCampaignRewardDto[]> {
	const rewards = await BattlepassRewardModel.find({ campaignId })
		.sort({ level: 1 })
		.populate("itemId", { image: 1, name: 1, quality: 1 })
		.lean<RewardDoc[]>();
	return rewards.map((r) => {
		const item = isPopulated(r.itemId) ? r.itemId : null;
		const rawId = item ? item._id : r.itemId;
		const itemId = rawId ? String(rawId) : "";
		return {
			_id: String(r._id),
			campaignId: String(r.campaignId),
			id: String(r._id),
			item: item
				? {
						id: itemId,
						image: item.image ?? "",
						name: item.name ?? "",
						quality: item.quality ?? null,
					}
				: null,
			itemId,
			level: r.level,
		};
	});
}

/** `acceptSound: null` (or "") clears the voice line: stored as unset (#328). */
function splitAcceptSound(input: Record<string, unknown>) {
	const { acceptSound, ...rest } = input;
	const clear = "acceptSound" in input && !acceptSound;
	return {
		rest: acceptSound ? { ...rest, acceptSound } : rest,
		unset: clear ? { acceptSound: 1 as const } : null,
	};
}

export async function createContract(
	input: Record<string, unknown>
): Promise<AdminContractDto> {
	const contract = await ContractModel.create(splitAcceptSound(input).rest);
	return toContractDto(contract);
}

export async function updateContract(
	id: string,
	input: Record<string, unknown>
): Promise<AdminContractDto> {
	const { rest, unset } = splitAcceptSound(input);
	// A player contract is changed only through its own staff actions.
	const contract = await ContractModel.findOneAndUpdate(
		{ _id: id, ...STAFF_CONTRACT_FILTER },
		{
			...(Object.keys(rest).length > 0 ? { $set: rest } : {}),
			...(unset ? { $unset: unset } : {}),
		},
		{ returnDocument: "after", runValidators: true }
	).lean<ContractDoc>();
	if (!contract) {
		throw notFound("Contract");
	}
	return toContractDto(contract);
}
