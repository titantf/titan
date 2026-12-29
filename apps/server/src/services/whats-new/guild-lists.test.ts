// What a guild has that is new to one member (#1869): this week's contracts,
// and posts of the others since the member joined.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { WEEK_MS, weekStart } from "@hype/contracts/guilds-week";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	BlockModel,
	GuildContractWeekModel,
	GuildMemberModel,
	mongoose,
	PostModel,
	ReplyModel,
} = await import("@hype/db");
const { newGuildContracts, newGuildPosts } = await import("./guild-lists");
const { NEWS_START } = await import("./lists");
const { newSince } = await import("./news");
const { newComments } = await import("./player-lists");

const HOUR = 3_600_000;
const newId = () => new mongoose.Types.ObjectId();
type Id = ReturnType<typeof newId>;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

let seq = 0;
/** A player who joined `guildId` that long ago. */
async function member(guildId: Id, joinedAt: Date) {
	seq += 1;
	const userId = newId();
	const steamId = String(76_561_198_360_000_000n + BigInt(seq));
	await GuildMemberModel.create({
		guildId,
		joinedAt,
		rank: "member",
		steamId,
		userId,
	});
	return { id: String(userId), steamId };
}

async function pick(guildId: Id, pickedAt: Date, start: number) {
	const contractId = newId();
	await GuildContractWeekModel.create({
		guildId,
		members: 1,
		picks: [{ contractId, pickedAt, pickedById: newId() }],
		weekStart: new Date(start),
	});
	return String(contractId);
}

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("this week's contracts are new, also those from before the counters", async () => {
	const guildId = newId();
	const me = await member(guildId, new Date("2026-01-01T00:00:00.000Z"));
	const start = weekStart(Date.now());
	await pick(guildId, new Date(), start - WEEK_MS);
	const early = new Date("2026-02-01T00:00:00.000Z");
	const contract = await pick(guildId, early, start);
	const list = await newGuildContracts(me);
	expect(newSince(list, NEWS_START, me.id)).toEqual([contract]);
	expect(newSince(list, list.asOf, me.id)).toEqual([]);
});

test("who joins later has this week's contracts still to see", async () => {
	const guildId = newId();
	const joinedAt = ago(1);
	const me = await member(guildId, joinedAt);
	const contract = await pick(guildId, ago(3), weekStart(Date.now()));
	const list = await newGuildContracts(me);
	expect(newSince(list, ago(2), me.id)).toEqual([contract]);
});

test("without a guild there is nothing", async () => {
	const me = { id: String(newId()), steamId: "76561198360000000" };
	expect((await newGuildContracts(me)).items).toEqual([]);
	expect((await newGuildPosts(me, ago(24))).items).toEqual([]);
});

test("posts of the others since you joined, also those for members only", async () => {
	const guildId = newId();
	const me = await member(guildId, ago(2));
	const other = newId();
	const write = async (extra = {}) => {
		const post = await PostModel.create({
			authorId: other,
			createdAt: ago(1),
			guildId,
			kind: "user",
			message: "Raid tonight",
			...extra,
		});
		return String(post._id);
	};
	const forAll = await write();
	const forUs = await write({ guildOnly: true });
	await write({ authorId: new mongoose.Types.ObjectId(me.id) });
	await write({ createdAt: ago(3) });
	await write({ guildId: newId() });
	await write({ deleted: 1 });
	const { items } = await newGuildPosts(me, ago(24));
	expect(items.map(({ id }) => id).sort()).toEqual([forAll, forUs].sort());
	expect((await newGuildPosts(me, new Date())).items).toEqual([]);
});

test("a post by a player you blocked is not new to you", async () => {
	const guildId = newId();
	const me = await member(guildId, ago(2));
	const [blocked, other] = [newId(), newId()];
	const write = (authorId: Id) =>
		PostModel.create({
			authorId,
			createdAt: ago(1),
			guildId,
			kind: "user",
			message: "Raid tonight",
		});
	await write(blocked);
	const shown = await write(other);
	await BlockModel.create({
		blockedId: blocked,
		blockerId: new mongoose.Types.ObjectId(me.id),
	});
	const { items } = await newGuildPosts(me, ago(24));
	expect(items.map(({ id }) => id)).toEqual([String(shown._id)]);
});

test("nor is their comment on your page", async () => {
	const [me, blocked, other] = [newId(), newId(), newId()];
	const [quiet, busy] = [newId(), newId()];
	const comment = async (pageId: Id, authorId: Id) => {
		const thread = await PostModel.create({
			commentCount: 1,
			kind: "page",
			pageId: String(pageId),
			pageType: "trade",
		});
		await ReplyModel.create({
			authorId,
			createdAt: ago(1),
			message: "Still there?",
			postId: thread._id,
		});
	};
	await comment(quiet, blocked);
	await comment(busy, other);
	await BlockModel.create({ blockedId: blocked, blockerId: me });
	const items = await newComments("trade", [quiet, busy], me, ago(24));
	expect(items.map(({ id }) => id)).toEqual([String(busy)]);
});
