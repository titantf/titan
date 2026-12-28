// Guild XP and guild levels (#245): what a member's play adds and its daily
// cap (services/guilds/xp.ts), the job that adds it up and pays the level
// rewards (xp-apply.ts), and what the API shows and allows at a level.
import { describe, expect, test } from "bun:test";
import type { GuildActivity } from "@hype/contracts/guild-social";
import type { GuildDetail } from "@hype/contracts/guilds";
import type { GuildXpSource } from "@hype/contracts/guilds-rules";
import { withTransaction } from "@hype/db/lib/tx";

import { failOnCall } from "../services/market/testing/failpoint";
import {
	call,
	createGuild,
	crew,
	db,
	errorCode,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { GUILD_XP_DAILY_CAP, GUILD_XP_PER } = await import(
	"@hype/contracts/guilds-rules"
);
const { addGuildXp } = await import("../services/guilds/xp");
const { applyGuildXp, payGuildLevels } = await import(
	"../services/guilds/xp-apply"
);

const {
	BattlepassProgressModel,
	CampaignModel,
	GuildLevelRewardModel,
	GuildMemberModel,
	GuildModel,
	GuildXpModel,
	mongoose,
	NotificationModel,
} = db;

registerGuildTestDb();

const DAY = 86_400_000;
/** Noon of a fixed day: the cap's day never turns during a test. */
const NOON = new Date(Date.UTC(2026, 11, 20, 12));

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const newId = () => new mongoose.Types.ObjectId();

const earn = (
	user: TestUser,
	source: GuildXpSource,
	{ at = NOON, id = newId() }: { at?: Date; id?: ReturnType<typeof newId> } = {}
) =>
	withTransaction((session) =>
		addGuildXp({ at, id, source, userId: oid(user.id) }, session)
	);

/** Everyone in the guild joined long before the test's day. */
const settled = (guildId: string) =>
	GuildMemberModel.updateMany(
		{ guildId },
		{ $set: { joinedAt: new Date(NOON.getTime() - 5 * DAY) } }
	);

const memberOf = (user: TestUser) =>
	GuildMemberModel.findOne({ userId: user.id }).lean();

const detailOf = async (tag: string): Promise<GuildDetail> => {
	const res = await call("GET", `/${tag}`, null);
	expect(res.status).toBe(200);
	return (await res.json()) as GuildDetail;
};

const passXpOf = async (user: TestUser): Promise<number> =>
	(
		await BattlepassProgressModel.findOne({ userId: user.id }).lean<{
			xp: number;
		}>()
	)?.xp ?? 0;

describe("what a member's play adds", () => {
	test("one thing counts once, also when it is sent again", async () => {
		const { guild, member } = await crew();
		await settled(guild.id);
		const id = newId();
		expect(await earn(member, "contract", { id })).toBe(GUILD_XP_PER.contract);
		expect(await earn(member, "contract", { id })).toBe(0);
		expect(await GuildXpModel.countDocuments({ guildId: guild.id })).toBe(1);
		expect(await memberOf(member)).toMatchObject({
			xp: GUILD_XP_PER.contract,
			xpDay: "2026-12-20",
			xpToday: GUILD_XP_PER.contract,
		});
	});

	test("a member's day stops at the cap, the next day opens a new one", async () => {
		const { guild, member, officer } = await crew();
		await settled(guild.id);
		let total = 0;
		for (let i = 0; i < 4; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after another by design
			total += await earn(member, "contract");
		}
		expect(total).toBe(GUILD_XP_DAILY_CAP);
		expect(await earn(member, "supply")).toBe(0);
		// The cap is each member's own.
		expect(await earn(officer, "daily")).toBe(GUILD_XP_PER.daily);
		const tomorrow = new Date(NOON.getTime() + DAY);
		expect(await earn(member, "supply", { at: tomorrow })).toBe(
			GUILD_XP_PER.supply
		);
		// A late event of the full day counts for the newest day, not a new one.
		expect(await earn(member, "supply")).toBe(GUILD_XP_PER.supply);
		expect(await memberOf(member)).toMatchObject({
			xpDay: "2026-12-21",
			xpToday: 2 * GUILD_XP_PER.supply,
		});
	});

	test("things done at the same moment cannot pass the cap", async () => {
		const { guild, member } = await crew();
		await settled(guild.id);
		const got = await Promise.all(
			Array.from({ length: 5 }, () => earn(member, "contract"))
		);
		expect(got.reduce((sum, n) => sum + n, 0)).toBe(GUILD_XP_DAILY_CAP);
	});

	test("nothing in the first 24 hours, and nothing without a guild", async () => {
		const { guild, member } = await crew();
		await GuildMemberModel.updateOne(
			{ userId: member.id },
			{ $set: { joinedAt: new Date(NOON.getTime() - DAY / 2) } }
		);
		expect(await earn(member, "contract")).toBe(0);
		expect(await earn(await makeUser(), "contract")).toBe(0);
		expect(await GuildXpModel.countDocuments({ guildId: guild.id })).toBe(0);
	});
});

describe("the guild's level", () => {
	test("the job adds the rows once, raises the level and logs it", async () => {
		const { guild, member } = await crew();
		await settled(guild.id);
		// 50 below level 3, so one contract passes it.
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { level: 2, xp: 2950 } }
		);
		await earn(member, "contract");
		expect((await detailOf(guild.tag)).guild.guildXp).toBe(2950);

		const first = await applyGuildXp(NOON);
		expect(first.levels).toBe(1);
		await applyGuildXp(NOON);
		expect((await detailOf(guild.tag)).guild.guildXp).toBe(3050);
		expect(await GuildModel.findById(guild.id).lean()).toMatchObject({
			level: 3,
			xp: 3050,
		});
		expect(
			await GuildXpModel.countDocuments({ guildId: guild.id, pending: true })
		).toBe(0);

		const res = await call("GET", `/${guild.tag}/activity`, null);
		const log = (await res.json()) as GuildActivity;
		expect(log.items.filter((i) => i.kind === "level")).toMatchObject([
			{ level: 3, player: null },
		]);
	});

	test("a guild whose XP fails does not keep back the XP of the next (#4033)", async () => {
		const crews = [await crew(), await crew()];
		for (const { guild, member } of crews) {
			// biome-ignore lint/performance/noAwaitInLoops: one after another by design
			await settled(guild.id);
			await earn(member, "contract");
		}
		const waiting = () => GuildXpModel.countDocuments({ pending: true });
		expect(await waiting()).toBe(2);
		const armed = failOnCall(GuildXpModel, "updateMany");
		try {
			await expect(applyGuildXp(NOON)).rejects.toThrow(
				"1 guilds did not get their guild XP"
			);
		} finally {
			armed.restore();
		}
		expect(await waiting()).toBe(1);
		expect((await applyGuildXp(NOON)).guilds).toBe(1);
		for (const { guild } of crews) {
			// biome-ignore lint/performance/noAwaitInLoops: test assertions
			expect((await GuildModel.findById(guild.id).lean())?.xp).toBe(
				GUILD_XP_PER.contract
			);
		}
	});

	test("a disbanded guild takes its rows with it", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		await settled(guild.id);
		await earn(owner, "daily");
		expect((await call("DELETE", `/${guild.tag}`, owner)).status).toBe(200);
		expect(await GuildXpModel.countDocuments({ guildId: guild.id })).toBe(0);
	});
});

describe("level rewards", () => {
	test("wait for a pass, pay earners once, and never twice in another guild", async () => {
		const { guild, member, officer, owner } = await crew();
		await settled(guild.id);
		// Level 6 pays battle pass XP. The officer added too little for it.
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { level: 6, xp: 15_000 } }
		);
		await GuildMemberModel.updateMany(
			{ userId: { $in: [member.id, owner.id] } },
			{ $set: { xp: 500 } }
		);
		await GuildMemberModel.updateOne(
			{ userId: officer.id },
			{ $set: { xp: 90 } }
		);

		await CampaignModel.updateMany({}, { $set: { enabled: false } });
		expect((await payGuildLevels(NOON)).members).toBe(0);
		expect((await GuildModel.findById(guild.id).lean())?.paidLevel).toBe(1);

		await CampaignModel.create({
			enabled: true,
			endsAt: new Date(NOON.getTime() + 10 * DAY),
			name: "Guild XP Pass",
			slug: "guildxppass",
			startsAt: new Date(NOON.getTime() - 10 * DAY),
		});
		expect((await payGuildLevels(NOON)).members).toBe(2);
		expect((await payGuildLevels(NOON)).members).toBe(0);
		expect(await passXpOf(member)).toBe(50);
		expect(await passXpOf(owner)).toBe(50);
		expect(await passXpOf(officer)).toBe(0);
		expect(
			await GuildLevelRewardModel.find({ userId: member.id }).lean()
		).toMatchObject([{ level: 6, passXp: 50 }]);

		// The same player in another guild at the same level gets it no second time.
		const next = await crew();
		await call("POST", `/${guild.tag}/leave`, member);
		expect((await call("POST", `/${next.guild.tag}/join`, member)).status).toBe(
			200
		);
		await settled(next.guild.id);
		await GuildMemberModel.updateOne(
			{ userId: member.id },
			{ $set: { xp: 500 } }
		);
		await GuildModel.updateOne(
			{ _id: next.guild.id },
			{ $set: { level: 6, xp: 15_000 } }
		);
		expect((await payGuildLevels(NOON)).members).toBe(0);
		expect(await passXpOf(member)).toBe(50);
	});

	test("a member with a full pass is not told they got XP (#3966)", async () => {
		const { guild, member, owner } = await crew();
		await settled(guild.id);
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { level: 6, xp: 15_000 } }
		);
		await GuildMemberModel.updateMany(
			{ userId: { $in: [member.id, owner.id] } },
			{ $set: { xp: 500 } }
		);
		await CampaignModel.updateMany({}, { $set: { enabled: false } });
		const pass = await CampaignModel.create({
			enabled: true,
			endsAt: new Date(NOON.getTime() + 10 * DAY),
			name: "Full Pass",
			slug: "guildfullpass",
			startsAt: new Date(NOON.getTime() - 10 * DAY),
		});
		// No rewards on the track: the last level is 101.
		await BattlepassProgressModel.create({
			campaignId: pass._id,
			level: 101,
			userId: member.id,
			xp: 100,
		});
		expect((await payGuildLevels(NOON)).members).toBe(2);
		const messageTo = async (user: TestUser) =>
			(
				await NotificationModel.findOne({
					recipientId: user.id,
					type: "guild.level",
				}).lean()
			)?.message;
		expect(await messageTo(owner)).toContain("You got 50 battle pass XP.");
		expect(await messageTo(member)).toContain("Your battle pass is full");
		expect(await passXpOf(member)).toBe(100);
	});

	test("the owner picks a banner pattern the level has", async () => {
		const owner = await makeUser();
		const guild = await createGuild(owner);
		const pick = (pattern: string) =>
			call("PATCH", `/${guild.tag}`, owner, { body: { pattern } });
		const early = await pick("split");
		expect(early.status).toBe(403);
		expect(await errorCode(early)).toBe("GUILD_LEVEL_TOO_LOW");
		await GuildModel.updateOne(
			{ _id: guild.id },
			{ $set: { level: 2, xp: 1000 } }
		);
		expect((await pick("quarter")).status).toBe(403);
		expect((await pick("split")).status).toBe(200);
		expect((await detailOf(guild.tag)).guild.pattern).toBe("split");
	});
});
