// What account deletion does with the community Discord roles: the member is
// looked at on the bot's next round, not hours later, once the link is gone.
//
// Run: bun test src/services/core/account-data/discord-roles.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import type { CollectionPlan } from "./policy";

const PLUS_ROLE = "900000000000000021";
const ROLE_RULES = `plus=${PLUS_ROLE}`;

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_ROLE_RULES = ROLE_RULES;

const { AccountModel, DiscordRoleStateModel, mongoose, ProfileModel } =
	await import("@hype/db");
await import("../../../services");
const { parseRoleRules } = await import("../../discord-bot/community-settings");
const { dueMembers } = await import("../../discord-bot/role-sync");
const { eraseAccount } = await import("./delete");
const { accountPlans } = await import("./policy");

const HOUR_MS = 3_600_000;

let seq = 0;
/** A Titan+ player; with `discordId`, linked and looked at a moment ago. */
async function subscriber(discordId?: string) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_660_000_000n + BigInt(seq));
	await ProfileModel.collection.insertOne({
		name: `Subscriber ${seq}`,
		plusUntil: new Date(Date.now() + 240 * HOUR_MS),
		steamId,
		userId,
	});
	if (discordId) {
		await AccountModel.collection.insertOne({
			accountId: discordId,
			providerId: "discord",
			userId,
		});
		await DiscordRoleStateModel.create({
			discordId,
			nextAt: new Date(Date.now() + 6 * HOUR_MS),
		});
	}
	return { steamId, userId };
}

/** What the bot is told to do now, once a minute. */
async function due() {
	const rules = parseRoleRules(ROLE_RULES);
	if (!("value" in rules && rules.value)) {
		throw new Error("the role rules of this test are wrong");
	}
	return await dueMembers(rules.value);
}

/** The plans with one collection that cannot be cleared. */
const brokenPlans = () =>
	accountPlans().map((plan) =>
		plan.collection === "notifications"
			? { ...plan, model: null as unknown as CollectionPlan["model"] }
			: plan
	);

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		AccountModel.collection.deleteMany({}),
		DiscordRoleStateModel.collection.deleteMany({}),
		ProfileModel.collection.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("the community Discord roles of a deleted account", () => {
	test("are taken back on the bot's next round", async () => {
		const [gone, other] = ["910000000000000001", "910000000000000002"];
		const player = await subscriber(gone);
		await subscriber(other);
		expect(await due()).toEqual([]);

		expect((await eraseAccount(player)).failed).toEqual([]);

		// Only the deleted one, and with no role left to keep.
		expect(await due()).toEqual([{ discordId: gone, roles: [] }]);
	});

	test("stay while a run that stopped part-way keeps the link", async () => {
		const discordId = "910000000000000003";
		const player = await subscriber(discordId);

		const stopped = await eraseAccount(player, new Date(), brokenPlans());
		expect(stopped.failed).toContain("notifications");
		expect(await AccountModel.countDocuments({ accountId: discordId })).toBe(1);
		expect(await due()).toEqual([]);

		expect((await eraseAccount(player)).failed).toEqual([]);
		expect(await due()).toEqual([{ discordId, roles: [] }]);
	});

	test("need no look when no Discord account was linked", async () => {
		const player = await subscriber();

		expect((await eraseAccount(player)).failed).toEqual([]);
		expect(await DiscordRoleStateModel.countDocuments()).toBe(0);
	});
});
