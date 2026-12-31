// The Contracts tab of a profile (#3638) through the real app: what everybody
// may read of a player's contracts, and every reason to refuse: a private
// profile, contracts set to private and a banned viewer. A block changes
// nothing here, like on the Trades tab.
//
// Run: bun test src/routes/social/profile-contracts.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { HubContract } from "@hype/contracts/contracts-hub";
import {
	type ProfileContracts,
	profileContractsSchema,
} from "@hype/contracts/profile-contracts";

import {
	questOf,
	runOf,
	type Seeded,
	seedContract,
} from "../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	BanModel,
	BattlepassProgressModel,
	BlockModel,
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	ContractModel,
	ContractRunModel,
	mongoose,
	ProfileModel,
	UserChallengeModel,
} = await import("@hype/db");
const { allStepsDuring, timesOf } = await import(
	"../../services/game/testing/steps"
);
const { forgetBanLockouts } = await import("../../lib/ban-gate");
const { routeHarness } = await import("../../testing/route-harness");
const { get, makeUser } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;
interface Refusal {
	error?: { code?: string; message?: string };
}

const DAY = 86_400_000;
const FINISHED = new Date("2026-12-20T10:00:00.000Z");
const CLAIMED = new Date("2026-12-20T11:00:00.000Z");

const pathOf = ({ steamId }: User) =>
	`/api/social/profiles/${steamId}/contracts`;
const idsOf = ({ steamId, id }: User) => ({
	steamId,
	userId: new mongoose.Types.ObjectId(id),
});

let owner: User;
let staff: User;
let stranger: User;
/** Hides their profile. */
let shut: User;
/** Hides only their contracts. */
let secretive: User;

let job: Seeded;
let guildJob: Seeded;
let activeRun: string;
let guildRun: string;
let doneRun: string;
const droppedRuns: string[] = [];
let quest: string;

const setting = (user: User, name: string) =>
	ProfileModel.updateOne(
		{ steamId: user.steamId },
		{ $set: { [`settings.${name}`]: true } }
	);

/** A live campaign with two steps, one of them not open yet. */
async function campaign(
	name: string,
	categoryId: InstanceType<typeof mongoose.Types.ObjectId>,
	code = ""
) {
	const now = Date.now();
	const set = await ChallengeSetModel.create({
		categoryId,
		code,
		description: "",
		enabled: true,
		expiresAt: new Date(now + 30 * DAY),
		name,
		rewardRequirement: 0,
		unlockAt: new Date(now - DAY),
	});
	const step = (stepName: string, unlockAt: Date) => ({
		description: "",
		lawModuleId: job.kill,
		map: "",
		name: stepName,
		points: 5,
		setId: set._id,
		unlockAt,
	});
	const [open] = await ChallengeModel.insertMany([
		step(`${name} open step`, new Date(now - DAY)),
		step(`${name} secret step`, new Date(now + 3 * DAY)),
	]);
	return { challengeId: open?._id, setId: set._id };
}

const progressOn = (
	user: User,
	{ challengeId, setId }: Awaited<ReturnType<typeof campaign>>
) =>
	UserChallengeModel.create({
		challengeId,
		progress: 2,
		setId,
		status: "active",
		...idsOf(user),
	});

// One set of rows for the whole file: the campaigns are kept in memory.
beforeAll(async () => {
	await resetTestDatabase();
	owner = await makeUser("Open Owen");
	staff = await makeUser("Staff Spy", "mod");
	stranger = await makeUser("Stranger Scout");
	shut = await makeUser("Shut Shauna");
	secretive = await makeUser("Secret Sam");
	job = await seedContract("Skullcove Run", { category: "job" });
	guildJob = await seedContract("Guild Errand", { category: "job" });
	await ContractModel.updateOne(
		{ _id: guildJob.contractId },
		{ $set: { origin: "guild" } }
	);

	activeRun = await runOf(idsOf(owner), job, "active");
	guildRun = await runOf(idsOf(owner), guildJob, "active", "side");
	await ContractRunModel.updateOne(
		{ _id: activeRun },
		{ $set: { entryFee: { amount: 500, currency: "credits" }, pinned: true } }
	);
	doneRun = await runOf(idsOf(owner), job, "complete");
	await ContractRunModel.updateOne(
		{ _id: doneRun },
		{
			$set: {
				completedAt: FINISHED,
				rewardedAt: CLAIMED,
				status: "rewarded",
			},
		}
	);
	for (const status of ["abandoned", "overdue", "expired"]) {
		// biome-ignore lint/performance/noAwaitInLoops: a few rows, one at a time
		const run = await runOf(idsOf(owner), job, "complete");
		await ContractRunModel.updateOne({ _id: run }, { $set: { status } });
		droppedRuns.push(run);
	}
	quest = (await questOf(idsOf(owner))).playerQuestId;

	const { _id: group } = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Mann Co. World Tour",
	});
	await progressOn(owner, await campaign("Started Tour", group));
	await campaign("Untouched Tour", group);
	await progressOn(owner, await campaign("Coded Tour", group, "ELF"));

	await runOf(idsOf(shut), job, "active");
	await setting(shut, "privateProfile");
	await runOf(idsOf(secretive), job, "active");
	await setting(secretive, "privateContracts");
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const read = async (user: User, viewer?: User) => {
	const { body, status } = await get<ProfileContracts>(pathOf(user), viewer);
	expect(status).toBe(200);
	return profileContractsSchema.parse(body);
};

const refusal = async (user: User, viewer?: User) => {
	const { body, status } = await get<Refusal>(pathOf(user), viewer);
	return { code: body.error?.code, status };
};

const byId = (contracts: HubContract[], id: string) =>
	contracts.find((contract) => contract.id === id);

describe("what everybody may read", () => {
	test("is the same for a visitor, a stranger, a moderator and the player", async () => {
		const visitor = await read(owner);
		expect(visitor.hidden).toBe(false);
		for (const viewer of [stranger, staff, owner]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			const { contracts, groups } = await read(owner, viewer);
			expect(contracts.map(({ id }) => id)).toEqual(
				visitor.contracts.map(({ id }) => id)
			);
			expect(groups).toEqual(visitor.groups);
		}
	});

	test("shows running contracts and quests with their progress", async () => {
		const { contracts } = await read(owner);
		const running = byId(contracts, activeRun);
		expect(running).toMatchObject({ name: "Skullcove Run", status: "active" });
		expect(running?.tasks[0]).toMatchObject({ goal: 5, progress: 2 });
		expect(byId(contracts, quest)?.tasks[0]).toMatchObject({ progress: 3 });
	});

	test("shows a claimed contract with its dates, not a dropped or missed one", async () => {
		const { contracts } = await read(owner);
		expect(byId(contracts, doneRun)).toMatchObject({
			claimedAt: CLAIMED.toISOString(),
			completedAt: FINISHED.toISOString(),
			status: "rewarded",
		});
		for (const run of droppedRuns) {
			expect(byId(contracts, run)).toBeUndefined();
		}
	});

	test("keeps what they paid, pins and reports to the player", async () => {
		const { contracts } = await read(owner);
		expect(byId(contracts, activeRun)?.pinned).toBe(false);
		for (const contract of contracts) {
			expect(contract).toMatchObject({
				dropFeeCents: null,
				pinned: false,
				reportedByMe: false,
				reports: 0,
			});
			for (const key of ["dropFees", "entryFee", "guildContractId", "wantId"]) {
				expect(contract).not.toHaveProperty(key);
			}
		}
	});

	test("leaves out a contract only their guild may read", async () => {
		const body = await read(owner, staff);
		expect(byId(body.contracts, guildRun)).toBeUndefined();
		expect(JSON.stringify(body)).not.toContain("Guild Errand");
	});

	test("shows a campaign they started, without its secret steps", async () => {
		const body = await read(owner);
		const text = JSON.stringify(body);
		const started = body.contracts.find(({ name }) => name === "Started Tour");
		expect(started?.tasks.map(({ progress }) => progress)).toEqual([2]);
		expect(started?.pack?.steps).toHaveLength(1);
		expect(text).not.toContain("secret step");
		expect(text).not.toContain("Untouched Tour");
		// A campaign behind a code: its name would give it away.
		expect(text).not.toContain("Coded Tour");
	});

	test("reads the campaigns only for a player who got somewhere in one, and the pass once", async () => {
		await CampaignModel.create({
			enabled: true,
			endsAt: new Date(Date.now() + DAY),
			name: "Pass",
			slug: "pass",
			startsAt: new Date(Date.now() - DAY),
		});
		const steps = async (user: User) => {
			await read(user);
			const made = await allStepsDuring(() => read(user));
			return {
				campaigns: timesOf(made, `${ChallengeModel.collection.name}.find`) > 0,
				pass: timesOf(
					made,
					`${BattlepassProgressModel.collection.name}.findOne`
				),
			};
		};
		expect(await steps(owner)).toEqual({ campaigns: true, pass: 1 });
		expect(await steps(stranger)).toEqual({ campaigns: false, pass: 1 });
	});
});

describe("who is refused", () => {
	test("404 for nobody", async () => {
		const { status } = await get(
			"/api/social/profiles/76561190000000001/contracts"
		);
		expect(status).toBe(404);
	});

	test("a private profile opens for its owner and moderators only", async () => {
		for (const viewer of [undefined, stranger]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			expect(await refusal(shut, viewer)).toEqual({
				code: "FORBIDDEN",
				status: 403,
			});
		}
		for (const viewer of [shut, staff]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			expect((await read(shut, viewer)).contracts).toHaveLength(1);
		}
	});

	test("private contracts open for their owner and moderators only", async () => {
		for (const viewer of [undefined, stranger]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			expect(await refusal(secretive, viewer)).toEqual({
				code: "PRIVATE_CONTRACTS",
				status: 403,
			});
		}
		for (const viewer of [secretive, staff]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			const body = await read(secretive, viewer);
			expect(body.hidden).toBe(true);
			expect(body.contracts).toHaveLength(1);
		}
	});

	test("a banned viewer is refused on all three tabs", async () => {
		const banned = await makeUser("Banned Bill");
		await BanModel.create({
			permanent: true,
			reason: "Aimbot",
			steamId: banned.steamId,
			userId: banned.id,
		});
		forgetBanLockouts(banned.steamId);
		for (const path of [
			pathOf(owner),
			`/api/inventory/users/${owner.steamId}/items`,
			`/api/inventory/collection/${owner.steamId}?view=book`,
			`/api/pets/book/${owner.steamId}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one read at a time keeps failures readable
			const { body, status } = await get<Refusal>(path, banned);
			expect({ code: body.error?.code, path, status }).toEqual({
				code: "BANNED",
				path,
				status: 403,
			});
		}
	});

	test("a banned player's contracts stay open, like their profile", async () => {
		const banned = await makeUser("Banned Betty");
		await runOf(idsOf(banned), job, "active");
		await BanModel.create({
			permanent: true,
			reason: "Aimbot",
			steamId: banned.steamId,
			userId: banned.id,
		});
		expect((await read(banned, stranger)).contracts).toHaveLength(1);
	});

	test("a block in either direction leaves the reads open", async () => {
		const blocker = await makeUser("Blocking Bob");
		await BlockModel.create({
			blockedId: idsOf(owner).userId,
			blockerId: idsOf(blocker).userId,
		});
		for (const [user, viewer] of [
			[owner, blocker],
			[blocker, owner],
		] as const) {
			for (const path of [
				pathOf(user),
				`/api/inventory/users/${user.steamId}/items`,
				`/api/inventory/collection/${user.steamId}?view=book`,
				`/api/pets/book/${user.steamId}`,
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: one read at a time keeps failures readable
				expect((await get(path, viewer)).status).toBe(200);
			}
		}
	});
});
