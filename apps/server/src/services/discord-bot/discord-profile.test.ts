// GET /api/discord/bot/profile through the real app and a test database: what
// a profile shows, and that nobody sees more of a hidden player than /rank
// would show.
import { beforeAll, describe, expect, test } from "bun:test";

import { GUILD_COLORS, GUILD_EMBLEMS } from "@hype/contracts/guilds-limits";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { type ProfileLookup, profileLookupSchema } from "./game-schemas";
import { bootBotApi, ID, NOT_FOUND, TOKEN_HASHES } from "./test-helpers";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { call, steamIds, userIds } = await bootBotApi();
const {
	GuildMemberModel,
	GuildModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	StoreItemModel,
	UserModel,
} = await import("@hype/db");

async function profile(path: string, discordId?: string) {
	const { body, status } = await call(`/profile${path}`, { discordId });
	return { body: body as unknown as ProfileLookup, status };
}

describe("GET /profile", () => {
	beforeAll(async () => {
		await ProfileModel.updateOne(
			{ userId: userIds.Bravo },
			{ $set: { plusUntil: new Date(Date.now() + 86_400_000) } }
		);
		await ServerPlaytimeModel.create({
			blu: 1800,
			red: 1800,
			steamId: steamIds.Bravo,
			total: 5400,
		});
		const guild = await GuildModel.create({
			color: GUILD_COLORS[0],
			emblem: GUILD_EMBLEMS[0],
			memberCount: 1,
			name: "Fixture Guild",
			nameKey: "fixture guild",
			ownerId: userIds.Bravo,
			tag: "FIX",
		});
		await GuildMemberModel.create({
			guildId: guild._id,
			rank: "owner",
			steamId: steamIds.Bravo,
			userId: userIds.Bravo,
		});
		const items = await StoreItemModel.insertMany([
			...Array.from({ length: 5 }, (_, i) => ({
				image: "badge.png",
				name: `Badge ${i + 1}`,
				type: "Badge",
			})),
			{ image: "hat.png", name: "A hat", type: "Hat" },
		]);
		await InventoryItemModel.insertMany(
			items.map((item) => ({
				itemId: item._id,
				quantity: 1,
				userId: userIds.Bravo,
			}))
		);
	});

	test("by name: level progress, playtime, guild and badges", async () => {
		const { body, status } = await profile("?q=Bravo");
		expect(status).toBe(200);
		expect(profileLookupSchema.parse(body)).toEqual(body);
		expect(body).toMatchObject({
			player: { level: 5, name: "Bravo", score: 5000 },
			profile: {
				badgesOwned: 5,
				guild: { name: "Fixture Guild", tag: "FIX" },
				hoursPlayed: 1.5,
				title: "Titan+",
				xpForNextLevel: 1000,
				xpIntoLevel: 0,
			},
			status: "ok",
		});
		const badges = body.status === "ok" ? body.profile.badges : [];
		expect(badges).toHaveLength(4);
		expect(badges.every((b) => b.name.startsWith("Badge "))).toBe(true);
	});

	test("after a rebirth: the level and its XP start over, the total stays", async () => {
		const where = { userId: userIds.Bravo };
		await ProfileModel.updateOne(where, {
			$set: { rebirth: { count: 2, spentXp: 2500 } },
		});
		const { body } = await profile("?q=Bravo");
		await ProfileModel.updateOne(where, { $unset: { rebirth: 1 } });
		expect(body).toMatchObject({
			player: { level: 2, rebirths: 2, score: 5000 },
			profile: { xpForNextLevel: 1000, xpIntoLevel: 500 },
		});
	});

	test("undercover staff have no staff title (#1242)", async () => {
		const title = async () => {
			const { body } = await profile("?self=true", ID.alpha);
			return body.status === "ok" ? body.profile.title : body.status;
		};
		const setUndercover = (on: boolean) =>
			ProfileModel.updateOne(
				{ userId: userIds.Alpha },
				{ $set: { "settings.undercover": on } }
			);
		await UserModel.updateOne(
			{ _id: userIds.Alpha },
			{ $set: { role: "admin" } }
		);
		expect(await title()).toBe("Admin");
		await setUndercover(true);
		expect(await title()).toBeNull();
		await setUndercover(false);
		await UserModel.updateOne(
			{ _id: userIds.Alpha },
			{ $set: { role: "user" } }
		);
	});

	test("a badge inside a present is not told", async () => {
		const [secret] = await StoreItemModel.insertMany([
			{ image: "badge.png", name: "Secret badge", type: "Badge" },
		]);
		const row = await InventoryItemModel.create({
			itemId: secret?._id,
			quantity: 1,
			userId: userIds.Bravo,
			wrap: { at: new Date(), by: userIds.Alpha },
		});
		const { body } = await profile("?q=Bravo");
		await InventoryItemModel.deleteOne({ _id: row._id });
		expect(body).toMatchObject({ profile: { badgesOwned: 5 } });
		expect(JSON.stringify(body)).not.toContain("Secret badge");
	});

	test("a private inventory: only the badges on the Featured Items card", async () => {
		const where = { userId: userIds.Bravo };
		const picked = await StoreItemModel.findOne({ name: "Badge 1" }).lean();
		await ProfileModel.updateOne(where, {
			$set: {
				"settings.featuredItems": [String(picked?._id)],
				"settings.privateInventory": true,
			},
		});
		const byName = await profile("?q=Bravo");
		// The owner's own answer is posted where others read it.
		const own = await profile("?self=true", ID.bravo);
		await ProfileModel.updateOne(where, {
			$unset: { "settings.featuredItems": 1 },
		});
		const automatic = await profile("?q=Bravo");
		await ProfileModel.updateOne(where, {
			$set: { "settings.privateInventory": false },
		});
		for (const { body } of [byName, own]) {
			expect(body).toMatchObject({
				profile: { badges: [{ name: "Badge 1" }], badgesOwned: 1 },
			});
		}
		// Without a pick the card shows every badge, to visitors too.
		expect(automatic.body).toMatchObject({ profile: { badgesOwned: 5 } });
	});

	test("a private player does not hide a public one of the same name", async () => {
		const namesake = await ProfileModel.create({
			name: "Bravo",
			score: 99_999,
			settings: { privateProfile: true },
			steamId: "76561198399999990",
			userId: new mongoose.Types.ObjectId(),
		});
		const { body } = await profile("?q=Bravo");
		await ProfileModel.deleteOne({ _id: namesake._id });
		expect(body).toMatchObject({
			player: { private: false, steamId: steamIds.Bravo },
			status: "ok",
		});
	});

	test("a player with nothing extra: empty, not an error", async () => {
		const { body } = await profile("?self=true", ID.alpha);
		expect(body).toMatchObject({
			player: { name: "Alpha" },
			profile: {
				badges: [],
				badgesOwned: 0,
				guild: null,
				hoursPlayed: null,
				title: null,
			},
		});
	});

	test("a member who shares is shown to others", async () => {
		const { body } = await profile("", ID.bravo);
		expect(body).toMatchObject({ player: { name: "Bravo" }, status: "ok" });
	});

	test("the owner of a private profile sees it, marked private", async () => {
		const { body } = await profile("?self=true", ID.hidden);
		expect(body).toMatchObject({ player: { name: "Hidden", private: true } });
	});

	test("not linked, not shared, private and unknown all answer the same", async () => {
		for (const [path, id] of [
			["", ID.alpha],
			["", ID.hidden],
			["", ID.nobody],
			["?q=Hidden", undefined],
			["?q=Nobody%20at%20all", undefined],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const { body, status } = await profile(path, id);
			expect(status).toBe(200);
			expect(body as unknown).toEqual(NOT_FOUND);
		}
	});

	test("nobody named: 400. No token: 401", async () => {
		expect((await profile("")).status).toBe(400);
		expect((await call("/profile?q=Bravo", { token: null })).status).toBe(401);
	});
});
