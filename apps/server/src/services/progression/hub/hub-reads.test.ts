// What one read of the contracts hub asks the database (#3182): nothing per
// author of a player job, and nothing twice for the parts that share it.
// Run: cd apps/server && bun test src/services/progression/hub/hub-reads.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	BattlepassProgressModel,
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeSetModel,
	ContractModel,
	ContractRankRuleModel,
	GuildContractWeekModel,
	GuildMemberModel,
	mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
	PlayerQuestModel,
} from "@hype/db";

import {
	jobBy,
	player,
	questOf,
	runOf,
	seedContract,
} from "../../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { allStepsDuring, timesOf } from "../../game/testing/steps";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { buildHub } = await import("./hub");

setDefaultTimeout(60_000);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
}, 60_000);

beforeEach(clearTestDatabase);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** A player job on the board, of an author of its own. */
async function workshopJob(name: string) {
	const author = await player();
	const { contractId } = await seedContract(name, {});
	await ContractModel.updateOne(
		{ _id: contractId },
		{ $set: { kind: "player" } }
	);
	await jobBy(author, contractId, { name });
}

/** The steps of a hub read, once what is kept in memory is there. */
async function stepsOf(userId: mongoose.Types.ObjectId): Promise<string[]> {
	await buildHub(String(userId));
	return (await allStepsDuring(() => buildHub(String(userId)))).sort();
}

describe("the reads of the contracts hub", () => {
	test("are the same for one author and for six, and shared by its parts", async () => {
		const me = await player(500, 90_000);
		// Without a running pass nobody's progress is read.
		await CampaignModel.create({
			enabled: true,
			endsAt: new Date(Date.now() + 86_400_000),
			name: "Pass",
			slug: "pass",
			startsAt: new Date(Date.now() - 86_400_000),
		});
		const held = await seedContract("Street Sweeper", { category: "job" });
		await runOf(me, held, "active");
		await questOf(me);
		await GuildMemberModel.create({
			guildId: new mongoose.Types.ObjectId(),
			userId: me.userId,
		});
		await seedContract("Rank S", { category: "class", tier: "s" });
		await workshopJob("Job 0");
		const one = await stepsOf(me.userId);
		for (let i = 1; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the seeds share their items
			await workshopJob(`Job ${i}`);
		}
		const six = await stepsOf(me.userId);
		const hub = await buildHub(String(me.userId));
		expect(hub.contracts.filter((c) => c.name.startsWith("Job"))).toHaveLength(
			6
		);
		expect(six).toEqual(one);

		const times = (model: { collection: { name: string } }, method: string) =>
			timesOf(six, `${model.collection.name}.${method}`);
		expect({
			battlePass: times(CampaignModel, "findOne"),
			battlePassProgress: times(BattlepassProgressModel, "findOne"),
			guildWeek: times(GuildContractWeekModel, "findOne"),
			// The rows of the board (its locks and rewards share them), those of the
			// contracts the player holds, and the authors' open jobs.
			jobs: times(PlayerContractModel, "find"),
			payouts: times(PlayerContractPayoutModel, "find"),
			quests: times(PlayerQuestModel, "find"),
			rankRules: times(ContractRankRuleModel, "find"),
		}).toEqual({
			battlePass: 1,
			battlePassProgress: 1,
			guildWeek: 1,
			jobs: 3,
			payouts: 1,
			quests: 1,
			rankRules: 1,
		});
		// The picks and the author of side contracts.
		expect(times(GuildMemberModel, "findOne")).toBeLessThanOrEqual(2);
	});

	test("a campaign shows its own picture, else that of its group", async () => {
		const group = await ChallengeCategoryModel.create({
			banner: "https://cdn.example.com/group.png",
			enabled: true,
			name: "Tour",
		});
		const pack = async (
			name: string,
			categoryId: mongoose.Types.ObjectId,
			image?: string
		) => {
			const set = await ChallengeSetModel.create({
				categoryId,
				description: "",
				enabled: true,
				expiresAt: new Date(Date.now() + 86_400_000),
				image,
				name,
				rewardRequirement: 0,
				unlockAt: new Date(Date.now() - 86_400_000),
			});
			const { contractId } = await seedContract(name, { category: "job" });
			await ContractModel.updateOne(
				{ _id: contractId },
				{ $set: { campaignSetId: set._id } }
			);
		};
		const own = "https://cdn.example.com/own.png";
		await pack("Own Picture", group._id, own);
		await pack("Group Picture", group._id);
		await pack("No Group", new mongoose.Types.ObjectId());
		const { contracts } = await buildHub(null);
		const shown = Object.fromEntries(
			contracts.map((c) => [c.name, c.campaign?.image])
		);
		expect(shown).toEqual({
			"Group Picture": "https://cdn.example.com/group.png",
			"No Group": null,
			"Own Picture": own,
		});
	});
});
