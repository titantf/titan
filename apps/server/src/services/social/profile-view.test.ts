// Profile view aggregates are cached for other viewers (perf: dozens of
// counts per GET /api/social/profiles/:id) but always fresh for the owner.
//   cd apps/server && bun test src/services/social/profile-view.test.ts
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";
import {
	GamePlayerSocialModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	RoleLevelModel,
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
import { seedLive } from "../servers/live-state/testing";
import { clearCache } from "../stats/cache";
import { loadAuthors } from "./authors";
import { onlineWebUsers } from "./directory";
import { createPost } from "./posts";
import {
	getProfilePage,
	getProfileView,
	PROFILE_AGGREGATES_TTL_MS,
	type ProfilePage,
	type ProfileView,
} from "./profiles";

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

describe("profile presence", () => {
	test("away while the server marks the player AFK, playing again after (#200)", async () => {
		const player = await makeUser("Idler", { status: "HK - MvM x1000" });
		const serverId = new mongoose.Types.ObjectId();
		const report = (afk: boolean) =>
			seedLive(serverId, {
				playerList: [
					{ afk, class: 1, sessionTime: 60, steamId: player.steamId, team: 2 },
				],
				players: 1,
			});
		const presence = async () => (await view(player.steamId, null)).presence;
		await report(true);
		expect(await presence()).toMatchObject({
			away: true,
			server: "MvM x1000",
			state: "playing",
		});
		await report(false);
		const back = await presence();
		expect(back.state).toBe("playing");
		expect(back).not.toHaveProperty("away");
	});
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

	test("a private profile is hidden at once, also with its counters in memory", async () => {
		const owner = await makeUser("Shy");
		expect((await view(owner.steamId, null)).activity.posts).toBe(0);
		await ProfileModel.collection.updateOne(
			{ steamId: owner.steamId },
			{ $set: { settings: { privateProfile: true } } }
		);
		const hidden = await getProfileView(owner.steamId, null);
		expect(Object.keys(hidden).sort()).toEqual([
			"isPrivate",
			"user",
			"viewable",
		]);
		expect(hidden.user.steamId).toBe(owner.steamId);
	});

	test("expired counters are still sent while they are counted again (#1459)", async () => {
		const owner = await makeUser("Busy");
		expect((await view(owner.steamId, null)).activity.posts).toBe(0);
		await createPost(owner, "one more post");
		setSystemTime(new Date(Date.now() + PROFILE_AGGREGATES_TTL_MS + 1000));
		try {
			expect((await view(owner.steamId, null)).activity.posts).toBe(0);
		} finally {
			setSystemTime();
		}
		// The owner never gets the older ones.
		expect((await view(owner.steamId, owner)).activity.posts).toBe(1);
		expect((await view(owner.steamId, null)).activity.posts).toBe(1);
	});
});

describe("profile wishlist (#5490)", () => {
	test("open only when the player chose everyone", async () => {
		const openTo = async (settings: Record<string, unknown>) => {
			const { steamId } = await makeUser("Wisher", { settings });
			return (await view(steamId, null)).wishlistOpen;
		};
		expect(await openTo({ wishlist: "everyone" })).toBe(true);
		expect(await openTo({ wishlist: "friends" })).toBe(false);
		expect(await openTo({ wishlist: "private" })).toBe(false);
		expect(await openTo({})).toBe(false);
	});
});

describe("profile name", () => {
	test("chat colour tags in a Steam name are not part of it (#2380)", async () => {
		const player = await makeUser("<#ef8141>Painter #1");
		const hidden = await makeUser("<#ef8141>Quiet", {
			settings: { privateProfile: true },
		});
		expect((await view(player.steamId, null)).user.name).toBe("Painter #1");
		expect((await view(hidden.steamId, null)).user.name).toBe("Quiet");
	});
});

describe("undercover staff (#1242)", () => {
	const undercover = { settings: { undercover: true } };
	const staff = async (name: string, extra: Record<string, unknown>) => {
		const user = await makeUser(name, extra);
		await UserModel.updateOne({ _id: user.id }, { $set: { role: "admin" } });
		return { ...user, role: "admin" };
	};

	test("others read the role user; the player and staff the real one", async () => {
		const owner = await staff("Undercover", undercover);
		const open = await staff("Open", {});
		const other = await makeUser("Reader");
		for (const [viewer, role] of [
			[null, "user"],
			[other, "user"],
			[owner, "admin"],
			[{ ...other, role: "mod" }, "admin"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time
			const page = await getProfilePage(owner.steamId, viewer);
			expect(page.user).toMatchObject({ badge: null, role });
		}
		// Staff who are not undercover: as before.
		expect((await view(open.steamId, null)).user).toMatchObject({
			badge: { kind: "admin" },
			role: "admin",
		});
	});

	test("a private profile, author cards and the online list say user", async () => {
		const owner = await staff("Shy staff", {
			lastSeenWebAt: new Date(),
			settings: { privateProfile: true, undercover: true },
		});
		const open = await staff("Open undercover", {
			...undercover,
			lastSeenWebAt: new Date(),
		});
		const { user } = await getProfileView(owner.steamId, null);
		const author = (await loadAuthors([owner.id])).get(owner.id);
		const online = await onlineWebUsers();
		const listed = online.users.find((u) => u.id === open.id);
		// A private profile counts, but the list does not name it.
		expect(online.users.map((u) => u.id)).not.toContain(owner.id);
		expect(online.total).toBeGreaterThan(online.users.length);
		for (const shown of [user, author, listed]) {
			expect(shown).toMatchObject({ badge: null, role: "user" });
		}
	});
});

describe("the profile page", () => {
	test("the levels are on it, what staff set is read once (#1459)", async () => {
		const owner = await makeUser("Levels");
		const byHand = {
			reason: "Test",
			setAt: new Date(),
			setBy: new mongoose.Types.ObjectId(),
			userId: new mongoose.Types.ObjectId(owner.id),
		};
		await RoleLevelModel.create([
			{ ...byHand, level: 2, role: "donor" },
			{ ...byHand, level: 3, role: "hero" },
		]);
		await GamePlayerSocialModel.create({
			creator: { twitch: "titan_live" },
			steamId: owner.steamId,
		});
		const { ops, result } = await profileOps(() =>
			getProfilePage(owner.steamId, null)
		);
		const page = result as ProfilePage;
		expect(page.donor).toMatchObject({ level: 2, name: "Backer" });
		expect(page.roleLevels).toEqual([
			{ level: 3, role: "hero" },
			{ level: 1, role: "twitch" },
		]);
		expect(page.adminBadge).toBeNull();
		// The rest is the view as it was.
		expect(page).toMatchObject({ isPrivate: false, user: { id: owner.id } });
		// The badges share one read; the Contributor badge is part of the links
		// of the view, which have their own.
		const levelReads = ops
			.filter((op) => String(op.ns).endsWith(".role_levels"))
			.map((op) => (op.command as { filter: { role?: string } }).filter.role);
		expect(levelReads.toSorted()).toEqual(["contributor", undefined]);
	});

	test("a private profile has no levels for others, but for its owner", async () => {
		const owner = await makeUser("Quiet", {
			settings: { privateProfile: true },
		});
		const hidden = await getProfilePage(owner.steamId, null);
		expect(Object.keys(hidden).sort()).toEqual([
			"isPrivate",
			"user",
			"viewable",
		]);
		expect(await getProfilePage(owner.steamId, owner)).toMatchObject({
			donor: null,
			isOwner: true,
			roleLevels: [],
		});
	});

	test("an item made a moment ago shows, a copy of a gone one is skipped", async () => {
		const owner = await makeUser("Fresh");
		const userId = new mongoose.Types.ObjectId(owner.id);
		// The copy of the store in memory is loaded before the item is made.
		await view(owner.steamId, null);
		const [item] = await StoreItemModel.create([
			{ name: "Just made", quality: "Mythic", type: "Cosmetic" },
		]);
		await InventoryItemModel.insertMany([
			{ itemId: item?._id, userId },
			{ itemId: new mongoose.Types.ObjectId(), userId },
		]);
		const { featuredItems } = await view(owner.steamId, null);
		expect(featuredItems.map(({ name }) => name)).toEqual(["Just made"]);
	});
});
