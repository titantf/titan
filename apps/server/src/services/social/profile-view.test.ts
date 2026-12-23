// Profile view aggregates are cached for other viewers (perf: dozens of
// counts per GET /api/social/profiles/:id) but always fresh for the owner.
//   cd apps/server && bun test src/services/social/profile-view.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { profileOps } from "../../testing/profiler";
import { clearCache } from "../stats/cache";
import { createPost } from "./posts";
import { getProfileView, type ProfileView } from "./profiles";

const TEST_DB = SERVER_TEST_DB_URL;

let seq = 0;
async function makeUser(name: string, extra: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = `7656119${String(8_000_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name,
		steamId,
	});
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		joinedAt: new Date(),
		name,
		steamId,
		userId: user._id,
		...extra,
	});
	return { id: String(user._id), name, role: "user", steamId };
}

const view = async (
	steamId: string,
	viewer: { id: string; name: string; role: string } | null
) => (await getProfileView(steamId, viewer)) as ProfileView;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(TEST_DB);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
	await ProfileModel.createIndexes();
	clearCache("social:profile:");
}, 60_000);

afterAll(async () => {
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await clearTestDatabase();
	}
	await mongoose.disconnect();
});

describe("profile view aggregates", () => {
	test("other viewers get a cached snapshot; the owner always reads fresh", async () => {
		const owner = await makeUser("Owner", { country: "DE", score: 50 });
		const other = await makeUser("Other", { country: "DE", score: 80 });

		const first = await view(owner.steamId, other);
		expect(first.activity.posts).toBe(0);
		expect(first.ranking.country).toEqual({
			code: "DE",
			name: "Germany",
			rank: 2,
			total: 2,
		});
		// Germany is in Europe: the region rank sits next to the country rank.
		expect(first.ranking.region).toMatchObject({
			id: "eu",
			name: "Europe",
			rank: 2,
		});

		await createPost(owner, "a fresh post");

		// Another viewer (and signed-out) within the TTL: cached counts.
		expect((await view(owner.steamId, other)).activity.posts).toBe(0);
		expect((await view(owner.steamId, null)).activity.posts).toBe(0);

		// The owner sees their change right away and refreshes the cache.
		expect((await view(owner.steamId, owner)).activity.posts).toBe(1);
		expect((await view(owner.steamId, other)).activity.posts).toBe(1);
	});

	test("the view names the country and ranks every stored spelling together", async () => {
		const ivan = await makeUser("Ivan", { country: "Russia", score: 50 });
		await makeUser("Olga", { country: "Russian Federation", score: 80 });
		await makeUser("Petr", { country: "RU", score: 20 });
		const anon = await makeUser("Anon", {
			country: "Anonymous Proxy",
			score: 90,
		});

		const seen = await view(ivan.steamId, null);
		expect(seen.country).toBe("Russia");
		expect(seen.countryCode).toBe("RU");
		expect(seen.ranking.country).toEqual({
			code: "RU",
			name: "Russia",
			rank: 2,
			total: 3,
		});

		const hidden = await view(anon.steamId, null);
		expect(hidden.country).toBe("");
		expect(hidden.countryCode).toBeNull();
		expect(hidden.ranking.country).toBeNull();
	});

	test("country ranking uses the (country, score) index", async () => {
		// The shape of the real filter: every stored spelling of one country.
		const explain = (await ProfileModel.find({
			country: { $in: ["DE", "Germany"] },
			score: { $gte: 10 },
		})
			.explain("queryPlanner")
			.exec()) as unknown as {
			queryPlanner: { winningPlan: unknown };
		}[];
		const plan = JSON.stringify(
			(Array.isArray(explain) ? explain[0] : explain)?.queryPlanner
				?.winningPlan ?? explain
		);
		expect(plan).toContain("country_1_score_-1");
		expect(plan).not.toContain("COLLSCAN");
	});

	test("featured items read only the owner's featured rows; ranks are shared per score", async () => {
		const owner = await makeUser("Collector", { country: "FR", score: 33 });
		const [mythic, common, medal] = await StoreItemModel.create([
			{ name: "Shiny", quality: "Mythic", type: "Cosmetic" },
			{ name: "Plain", quality: "Common", type: "Cosmetic" },
			// Shown on the medal shelves instead (#1478).
			{ name: "Titan 1 medal", quality: "Mythic", type: "Medal" },
		]);
		const userId = new mongoose.Types.ObjectId(owner.id);
		await InventoryItemModel.insertMany([
			{ itemId: mythic?._id, userId },
			{ itemId: medal?._id, userId },
			...Array.from({ length: 500 }, () => ({ itemId: common?._id, userId })),
		]);
		clearCache();
		const {
			ops,
			result: { first, second },
		} = await profileOps(async () => {
			const firstView = await view(owner.steamId, null);
			const twin = await makeUser("Twin", { country: "FR", score: 33 });
			return { first: firstView, second: await view(twin.steamId, null) };
		});
		expect(first.featuredItems.map((i) => i.name)).toEqual(["Shiny"]);
		for (const op of ops.filter((o) =>
			String(o.ns).endsWith(".store_inventory")
		)) {
			// The 500 common copies are never read.
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(2);
		}
		// Same (score, country): the second profile reuses the rank counts
		// (overall, region and country: three counts by score, once).
		const rankCounts = ops.filter(
			(o) =>
				String(o.ns).endsWith(".profiles") &&
				o.command?.count === undefined &&
				o.command?.aggregate &&
				JSON.stringify(o.command.pipeline ?? []).includes('"score"')
		);
		expect(rankCounts.length).toBeLessThanOrEqual(3);
		expect(second.ranking).toEqual(first.ranking);
	});
});
