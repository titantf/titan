// Fixtures for the contracts hub route tests (routes/progression/hub.test.ts):
// a player profile, a stocked contract with its task, rewards and offers, a
// run of it, a held quest, and the player job behind a contract.
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	GameQuestDefModel,
	LawModuleModel,
	mongoose,
	PlayerContractModel,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	StoreItemModel,
} from "@hype/db";

type Oid = mongoose.Types.ObjectId;
const DAY = 86_400_000;
let seq = 0;

export async function player(credits = 0, score = 0) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	await ProfileModel.create({
		credits,
		name: `P${seq}`,
		score,
		steamId,
		userId,
	});
	return { steamId, userId };
}

export interface Seeded {
	contractId: Oid;
	itemId: Oid;
	kill: Oid;
}

export async function seedContract(
	name: string,
	meta: Record<string, unknown>,
	offers = 1
): Promise<Seeded> {
	const kill =
		(await LawModuleModel.findOne({ code: "kill" }).lean())?._id ??
		(
			await LawModuleModel.create({
				code: "kill",
				description: "Kill a player",
			})
		)._id;
	const credits =
		(await StoreItemModel.findOne({ legacyId: 2301 }).lean())?._id ??
		(
			await StoreItemModel.create({
				legacyId: 2301,
				name: "Credits",
				quality: "Mythic",
				type: "Display",
			})
		)._id;
	const tag =
		(await StoreItemModel.findOne({ legacyId: 5000 }).lean())?._id ??
		(
			await StoreItemModel.create({
				image: "images/items/tag.png",
				legacyId: 5000,
				name: "Name Tag",
				quality: "Rare",
				type: "Miscellaneous",
			})
		)._id;
	const contract = await ContractModel.create({ enabled: true, name });
	await GameContractMetaModel.create({
		author: "Saxton Hale",
		contractId: contract._id,
		level: 3,
		timeLimitSeconds: 86_400,
		...meta,
	});
	await ContractTaskModel.create({
		contractId: contract._id,
		description: "",
		goal: 5,
		lawModuleId: kill,
	});
	await GameContractRewardModel.insertMany([
		{ contractId: contract._id, itemId: credits, quantity: 20 },
		{ contractId: contract._id, itemId: tag, quantity: 1 },
	]);
	await ContractOfferModel.insertMany(
		Array.from({ length: offers }, (_, slot) => ({
			contractId: contract._id,
			expiresAt: new Date(Date.now() + DAY),
			slot,
			stockedAt: new Date(),
		}))
	);
	return { contractId: contract._id, itemId: tag, kill };
}

export async function runOf(
	owner: { steamId: string; userId: Oid },
	seeded: Seeded,
	status: "active" | "complete",
	category: "job" | "side" = "job"
) {
	const run = await ContractRunModel.create({
		acceptedAt: new Date(Date.now() - 3_600_000),
		category,
		completedAt: status === "complete" ? new Date() : undefined,
		contractId: seeded.contractId,
		playedSeconds: 1200,
		status,
		steamId: owner.steamId,
		userId: owner.userId,
	});
	await ContractTaskModel.create({
		contractId: seeded.contractId,
		description: "",
		goal: 5,
		lawModuleId: seeded.kill,
		progress: status === "complete" ? 5 : 2,
		runId: run._id,
	});
	return String(run._id);
}

export async function questOf(owner: { steamId: string; userId: Oid }) {
	const quest = await QuestModel.create({
		description: "Kill 25 medics",
		enabled: true,
		points: 25,
		reward: 5,
	});
	await GameQuestDefModel.create({ code: "kill", questId: quest._id });
	const held = await PlayerQuestModel.create({
		progress: 3,
		questId: quest._id,
		receivedAt: new Date(Date.now() - 3_600_000),
		status: 0,
		steamId: owner.steamId,
		userId: owner.userId,
	});
	return { playerQuestId: String(held._id), questId: quest._id };
}

/** The live player job of `author` behind `contractId`: $5 for one player. */
export const jobBy = (
	author: { steamId: string; userId: Oid },
	contractId = new mongoose.Types.ObjectId(),
	over: Record<string, unknown> = {}
) =>
	PlayerContractModel.create({
		authorId: author.userId,
		authorSteamId: author.steamId,
		contractId,
		durationDays: 7,
		endsAt: new Date(Date.now() + DAY),
		escrowCents: 500,
		feeCents: 0,
		name: "Odd Job",
		poolCents: 500,
		rewardCents: 500,
		runLimitHours: 24,
		slots: 1,
		status: "live",
		...over,
	});
