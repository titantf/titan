// What a deleted account leaves on things that stay with others: no name and
// no SteamID on the Bounty Heads taken of it, on the hunt page and in the feed,
// and no right on the servers of others. Rows about another player do not change.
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

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	GameJackpotRoundModel,
	GameServerModel,
	HuntCardModel,
	HuntModel,
	InventoryItemModel,
	LegendBossModel,
	mongoose,
	PostModel,
	QuestModel,
	SponsoredMapUploadModel,
	SponsoredPluginUploadModel,
	SponsoredServerModel,
} = await import("@hype/db");
await import("../../../services");
const { bountyHeadViews, headsOnCopies } = await import(
	"../../bounty-heads/view"
);
const { publicHunt } = await import("../../hunt/view");
const { eraseAccount } = await import("./delete");

const newId = () => new mongoose.Types.ObjectId();
type Id = ReturnType<typeof newId>;

interface Player {
	name: string;
	steamId: string;
	userId: Id;
}

let seq = 0;
function player(name: string): Player {
	seq += 1;
	return {
		name,
		steamId: String(76_561_198_640_000_000n + BigInt(seq)),
		userId: newId(),
	};
}

const erase = ({ steamId, userId }: Player) =>
	eraseAccount({ steamId, userId });

/** Nothing in `row` names this player. */
function expectNoTrace(row: unknown, { name, steamId }: Player) {
	const text = JSON.stringify(row);
	expect(text).not.toContain(name);
	expect(text).not.toContain(steamId);
}

async function insertPost(kind: string, payload: Record<string, unknown>) {
	const _id = newId();
	await PostModel.collection.insertOne({
		_id,
		createdAt: new Date(),
		deleted: false,
		kind,
		payload,
	});
	return _id;
}

async function payloadOf(id: Id): Promise<Record<string, unknown>> {
	const row = await PostModel.collection.findOne({ _id: id });
	return (row?.payload ?? {}) as Record<string, unknown>;
}

beforeAll(async () => {
	await resetTestDatabase();
});

beforeEach(async () => {
	await Promise.all([
		GameJackpotRoundModel.collection.deleteMany({}),
		GameServerModel.collection.deleteMany({}),
		HuntCardModel.collection.deleteMany({}),
		HuntModel.collection.deleteMany({}),
		LegendBossModel.collection.deleteMany({}),
		PostModel.collection.deleteMany({}),
		QuestModel.collection.deleteMany({}),
		SponsoredMapUploadModel.collection.deleteMany({}),
		SponsoredPluginUploadModel.collection.deleteMany({}),
		SponsoredServerModel.collection.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("Bounty Heads", () => {
	async function takeHead(killer: Player, victim: Player) {
		const _id = newId();
		await InventoryItemModel.collection.insertOne({
			_id,
			bountyHead: {
				amountCents: 500,
				claimEventId: `claim-${_id}`,
				claimedAt: new Date(),
				class: "heavy",
				items: [],
				team: "red",
				victimName: victim.name,
				victimSteamId: victim.steamId,
			},
			itemId: newId(),
			quantity: 1,
			steamId: killer.steamId,
			userId: killer.userId,
		});
		return _id;
	}

	test("the head and the killer's feed post stay, without the victim", async () => {
		const [killer, victim, other] = [
			player("Killer"),
			player("Vanished"),
			player("Present"),
		];
		const head = await takeHead(killer, victim);
		const otherHead = await takeHead(killer, other);
		const post = await insertPost("bounty_head", {
			count: 2,
			things: [
				{ id: String(head), name: victim.name },
				{ id: String(otherHead), name: other.name },
			],
			total: 2,
		});

		const tally = await erase(victim);
		expect(tally.failed).toEqual([]);
		expect(tally.anonymised.store_inventory).toBe(1);

		const heads = await headsOnCopies([String(head), String(otherHead)]);
		const mine = heads.get(String(head));
		expectNoTrace(mine, victim);
		expect(mine?.amountCents).toBe(500);
		expect(heads.get(String(otherHead))).toMatchObject({
			victimName: other.name,
			victimSteamId: other.steamId,
		});
		const [view] = await bountyHeadViews([mine]);
		expect(view?.victim).toEqual({ name: "Unknown player", steamId: "" });
		expect(await payloadOf(post)).toEqual({
			count: 2,
			things: [
				{ id: String(head), name: "a player" },
				{ id: String(otherHead), name: other.name },
			],
			total: 2,
		});

		// A run that tries again changes nothing more.
		const again = await erase(victim);
		expect(again.failed).toEqual([]);
		expect(again.anonymised.store_inventory).toBeUndefined();
	});
});

describe("the Hunt", () => {
	test("a hunt stays won and its cards found, without the player", async () => {
		const [winner, other] = [player("Vanished"), player("Present")];
		const huntId = newId();
		await HuntModel.collection.insertOne({
			_id: huntId,
			endedAt: new Date(),
			name: "First hunt",
			number: 1,
			state: "won",
			winner: { cards: 9, ...winner },
		});
		const card = (number: number, by: Player) => ({
			card: number,
			foundAt: new Date(),
			foundBy: by.userId,
			foundName: by.name,
			foundSteamId: by.steamId,
			huntId,
			itemId: newId(),
			serial: 900 + number,
		});
		await HuntCardModel.collection.insertMany([
			card(1, winner),
			card(2, other),
		]);

		const tally = await erase(winner);
		expect(tally.failed).toEqual([]);
		expect(tally.anonymised).toMatchObject({ hunt_cards: 1, hunts: 1 });

		const { hunt } = await publicHunt();
		expectNoTrace(hunt, winner);
		expect(hunt).toMatchObject({
			found: 2,
			state: "won",
			winner: null,
			winnerCards: 9,
		});
		const finders = hunt?.cards.map(({ foundBy }) => foundBy);
		expect(finders?.[0]).toBeNull();
		expect(finders?.[1]).toMatchObject({
			name: other.name,
			steamId: other.steamId,
		});
		const row = await HuntModel.findById(huntId).lean();
		expect(String(row?.winner?.userId)).toBe(String(winner.userId));
	});
});

describe("rights on servers", () => {
	test("the player is no co-admin and on no dev list any more", async () => {
		const [gone, other] = [player("Vanished"), player("Present")];
		const both = [gone.steamId, other.steamId];
		const server = newId();
		await GameServerModel.collection.insertOne({
			_id: server,
			address: "127.0.0.1:27015",
			devSteamIds: both,
			trust: "dev",
		});
		await SponsoredServerModel.collection.insertOne({
			active: true,
			coAdminSteamIds: both,
			gameServerId: server,
			source: "adopted",
			userId: other.userId,
		});

		expect((await erase(gone)).failed).toEqual([]);

		const registry = await GameServerModel.findById(server).lean();
		expect(registry?.devSteamIds).toEqual([other.steamId]);
		const sponsored = await SponsoredServerModel.findOne({
			gameServerId: server,
		}).lean();
		expect(sponsored?.coAdminSteamIds).toEqual([other.steamId]);
		expect(String(sponsored?.userId)).toBe(String(other.userId));
	});
});

describe("feed posts", () => {
	test("posts that name the player stay, without the name", async () => {
		const [gone, other] = [player("Vanished"), player("Present")];
		const won = (by: Player) => ({
			winnerName: by.name,
			winnerSteamId: by.steamId,
		});
		const ids = await Promise.all([
			insertPost("legend_defeated", { legend: "Merasmus", ...won(gone) }),
			insertPost("safe_unlocked", { safeNumber: 3, ...won(gone) }),
			insertPost("lottery_winner", { lotteryId: "7", ...won(gone) }),
			insertPost("marriage", {
				accepterName: gone.name,
				accepterSteamId: gone.steamId,
				proposerName: other.name,
				proposerSteamId: other.steamId,
			}),
			insertPost("marriage", {
				accepterName: other.name,
				accepterSteamId: other.steamId,
				proposerName: gone.name,
				proposerSteamId: gone.steamId,
			}),
			insertPost("anniversary", {
				partnerName: gone.name,
				partnerSteamId: gone.steamId,
				years: 1,
			}),
			insertPost("season_top", {
				season: 1,
				top: [
					{ name: gone.name, rank: 1, steamId: gone.steamId },
					{ name: other.name, rank: 2, steamId: other.steamId },
				],
			}),
		]);
		const kept = await insertPost("legend_defeated", {
			legend: "Merasmus",
			...won(other),
		});

		const tally = await erase(gone);
		expect(tally.failed).toEqual([]);
		expect(tally.anonymised.social_posts).toBe(ids.length);

		const payloads = await Promise.all(ids.map(payloadOf));
		expectNoTrace(payloads, gone);
		const [, , lottery, accepted, proposed, , season] = payloads;
		// The lottery still had a winner.
		expect(lottery?.won).toBe(true);
		expect(accepted).toMatchObject({
			accepterName: "Someone",
			proposerName: other.name,
		});
		expect(proposed).toMatchObject({ accepterName: other.name });
		expect(season?.top).toEqual([
			{ name: "a player", rank: 1, steamId: "" },
			{ name: other.name, rank: 2, steamId: other.steamId },
		]);
		expect(await payloadOf(kept)).toMatchObject(won(other));
	});
});

describe("things that stay with others", () => {
	test("a Legend, a jackpot, contracts and uploads stay, without the player", async () => {
		const [gone, other] = [player("Vanished"), player("Present")];
		const boss = (by: Player, slot: number) => ({
			_id: newId(),
			finalBlow: { steamId: by.steamId, userId: by.userId },
			name: "Merasmus",
			season: 1,
			slot,
			steamId: other.steamId,
		});
		await LegendBossModel.collection.insertMany([
			boss(gone, 1),
			boss(other, 2),
		]);
		const entry = (by: Player) => ({ ...by, cents: 0, coins: 5 });
		await GameJackpotRoundModel.collection.insertOne({
			entries: [entry(gone), entry(other)],
			noticeSteamIds: [gone.steamId, other.steamId],
			status: "refunded",
			totalCoins: 10,
		});
		const sponsored = (name: string, href: string) => ({
			description: "Get 5 kills",
			sponsor: { cents: 5, href, name, sponsoredId: newId() },
		});
		await QuestModel.collection.insertMany([
			sponsored(gone.name, `/u/${gone.steamId}`),
			sponsored(other.name, `/u/${other.steamId}`),
			sponsored("A server", "/servers/7"),
		]);
		const upload = ({ name, steamId, userId }: Player) => ({
			uploader: { id: String(userId), name, role: "owner", steamId },
		});
		const uploads = [SponsoredMapUploadModel, SponsoredPluginUploadModel];
		for (const model of uploads) {
			// biome-ignore lint/performance/noAwaitInLoops: two inserts
			await model.collection.insertMany([upload(gone), upload(other)]);
		}

		const tally = await erase(gone);
		expect(tally.failed).toEqual([]);
		expect(tally.anonymised).toMatchObject({
			legends_bosses: 1,
			quests: 1,
			sponsored_map_uploads: 1,
			sponsored_plugin_uploads: 1,
		});

		const bosses = await LegendBossModel.collection.find().toArray();
		const rounds = await GameJackpotRoundModel.collection.find().toArray();
		const quests = await QuestModel.collection.find().toArray();
		const maps = await SponsoredMapUploadModel.collection.find().toArray();
		const plugins = await SponsoredPluginUploadModel.collection
			.find()
			.toArray();
		expectNoTrace([bosses, rounds, quests, maps, plugins], gone);

		// Nothing of the other player changed.
		expect(bosses[1]?.finalBlow.steamId).toBe(other.steamId);
		expect(rounds[0]?.entries).toHaveLength(2);
		expect(rounds[0]?.entries[1]).toMatchObject({
			coins: 5,
			name: other.name,
			steamId: other.steamId,
		});
		expect(rounds[0]?.noticeSteamIds).toEqual([other.steamId]);
		expect(quests.map(({ sponsor }) => sponsor.name)).toEqual([
			"a player",
			other.name,
			"A server",
		]);
		expect(quests[2]?.sponsor.href).toBe("/servers/7");
		for (const rows of [maps, plugins]) {
			expect(rows[0]?.uploader.name).toBe("Unknown player");
			expect(rows[1]?.uploader).toMatchObject({
				name: other.name,
				steamId: other.steamId,
			});
		}

		// A run that tries again changes nothing more.
		const again = await erase(gone);
		expect(again.failed).toEqual([]);
		for (const name of [
			"game_jackpot_rounds",
			"legends_bosses",
			"quests",
			"sponsored_map_uploads",
			"sponsored_plugin_uploads",
		]) {
			expect(again.anonymised[name]).toBeUndefined();
		}
	});
});
