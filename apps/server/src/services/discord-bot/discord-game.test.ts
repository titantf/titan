// The bot API's game routes (/api/discord/bot/season, /servers) through the
// real app and a test database: what they answer, and what they say about the
// asker.
import { beforeAll, describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import {
	type SeasonView,
	type ServersView,
	seasonViewSchema,
	serversViewSchema,
} from "./game-schemas";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { call, steamIds, userIds } = await bootBotApi();
const {
	CampaignModel,
	BattlepassRewardModel,
	GameServerModel,
	SeasonModel,
	SeasonPlayerModel,
	StoreItemModel,
} = await import("@hype/db");
const { recordHeartbeat } = await import("../servers/game");
const { clearCache } = await import("../stats/cache");
const { createApp } = await import("../../app");
const { absoluteSiteUrl } = await import("../../lib/site");

const DAY = 86_400_000;

async function get<T>(path: string, discordId?: string) {
	const { body, status } = await call(path, { discordId });
	return { body: body as unknown as T, status };
}

describe("GET /season", () => {
	test("before any season: nothing", async () => {
		const { body, status } = await get<SeasonView>("/season", ID.alpha);
		expect(status).toBe(200);
		expect(body).toEqual({ season: null, top: [], you: null });
	});

	describe("during a season", () => {
		beforeAll(async () => {
			await SeasonModel.create({
				endsAt: new Date(Date.now() + 10 * DAY),
				name: "Season 1",
				number: 1,
				startsAt: new Date(Date.now() - 10 * DAY),
			});
			await SeasonPlayerModel.insertMany(
				(
					[
						["Alpha", 3000],
						["Hidden", 900],
					] as const
				).map(([name, xp]) => ({
					country: "SG",
					season: 1,
					steamId: steamIds[name],
					userId: userIds[name],
					xp,
				}))
			);
		});

		test("the top players and the asker's own standing", async () => {
			const { body } = await get<SeasonView>("/season", ID.alpha);
			expect(seasonViewSchema.parse(body)).toEqual(body);
			expect(body.season).toMatchObject({ active: true, name: "Season 1" });
			expect(body.top[0]).toMatchObject({
				countryCode: "SG",
				name: "Alpha",
				rank: 1,
				xp: 3000,
			});
			expect(body.you).toMatchObject({
				name: "Alpha",
				pass: null,
				private: false,
				rank: 1,
				xp: 3000,
			});
			const level = body.you?.level ?? 0;
			expect(body.you?.nextBadge?.level).toBeGreaterThan(level);
		});

		test("no XP yet: level from zero, no rank", async () => {
			const { body } = await get<SeasonView>("/season", ID.bravo);
			expect(body.you).toMatchObject({
				nextBadge: { level: 5 },
				rank: null,
				xp: 0,
			});
		});

		test("a private profile is marked, so the bot answers it privately", async () => {
			const { body } = await get<SeasonView>("/season", ID.hidden);
			expect(body.you).toMatchObject({ private: true, xp: 900 });
		});

		test("not linked, or nobody named: the public part only", async () => {
			for (const id of [ID.nobody, undefined]) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				const { body } = await get<SeasonView>("/season", id);
				expect(body.top.length).toBeGreaterThan(0);
				expect(body.you).toBeNull();
			}
		});

		test("the running battle pass and its next reward", async () => {
			const campaign = await CampaignModel.create({
				enabled: true,
				endsAt: new Date(Date.now() + DAY),
				name: "Winter Pass",
				slug: "winterpass",
				startsAt: new Date(Date.now() - DAY),
			});
			const item = await StoreItemModel.create({
				image: "fixture.png",
				name: "Fixture Box",
			});
			await BattlepassRewardModel.create({
				campaignId: campaign._id,
				itemId: item._id,
				level: 2,
			});
			clearCache("discord:campaign");
			const { body } = await get<SeasonView>("/season", ID.alpha);
			expect(body.you?.pass).toMatchObject({
				level: 0,
				maxLevel: 2,
				name: "Winter Pass",
				nextReward: { level: 2, name: "Fixture Box" },
			});
		});
	});
});

describe("GET /servers and the join link", () => {
	test("servers that are up, and a way to the Play page for each", async () => {
		const make = (address: string, over: Record<string, unknown> = {}) =>
			GameServerModel.create({
				address,
				alias: "",
				countryId: "SG",
				flagId: "sg",
				region: "SEA",
				...over,
			});
		const up = await make("up.example:27015");
		const down = await make("down.example:27015");
		const off = await make("off.example:27015", { enabled: false });
		await recordHeartbeat(up._id, {
			bots: 4,
			connecting: 0,
			currentWave: 0,
			gameVersion: "1",
			hostname: "Titan.TF [SG] | Fixture Server",
			locked: false,
			map: "pl_badwater",
			mission: "",
			playerList: [],
			players: 10,
			pluginVersion: "1",
			slots: 24,
			smVersion: "1",
			status: "",
			totalWaves: 0,
		});
		clearCache("discord:servers");
		const { body, status } = await get<ServersView>("/servers");
		expect(status).toBe(200);
		expect(serversViewSchema.parse(body)).toEqual(body);
		expect(body.online).toBe(10);
		expect(body.servers).toEqual([
			{
				bots: 4,
				countryCode: "sg",
				id: String(up._id),
				map: expect.any(String),
				name: "Fixture Server",
				place: "SG",
				players: 10,
				slots: 24,
			},
		]);

		const join = (id: unknown) =>
			createApp().request(`/api/servers/${id}/connect`);
		const res = await join(up._id);
		expect(res.status).toBe(302);
		// The page opens Steam, and says so on a phone or for a server that is
		// down or not listed any more.
		const page = (connect: string) =>
			absoluteSiteUrl(`/servers?connect=${encodeURIComponent(connect)}`);
		expect(res.headers.get("location")).toBe(page("up.example:27015"));
		expect((await join(down._id)).headers.get("location")).toBe(
			page("down.example:27015")
		);
		expect((await join(off._id)).headers.get("location")).toBe(
			page(String(off._id))
		);
		expect((await join("nonsense")).status).toBe(400);
	});
});

describe("the token gate covers the game routes", () => {
	test("no token: 401", async () => {
		for (const path of ["/season", "/servers"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			expect((await call(path, { token: null })).status).toBe(401);
		}
	});
});
