// GET /api/social/levels: the career level beside player names, for many
// players at once. It is public for a private profile too, as on its own page.
//   cd apps/server && bun test src/services/social/level-tags.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { LevelTags } from "@hype/contracts/social";
import { LEVEL_TAGS_MAX } from "@hype/contracts/social-limits";
import {
	AccountModel,
	GuildMemberModel,
	GuildModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { Hono } from "hono";

import { type AppEnv, onError } from "../../lib/http";
import { levelRoutes } from "../../routes/social/levels";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { calculateLevel } from "../core/level";
import { readLevelTags } from "./level-tags";

// The shown level starts again at a rebirth (core/shown-level.ts).
const LEVEL_1 = { level: calculateLevel(90_000) };
const LEVEL_2 = { level: calculateLevel(10_000), rebirths: 3 };

const id = (n: number) => String(76_561_198_750_000_000n + BigInt(n));

async function player(n: number, fields: Record<string, unknown>) {
	await ProfileModel.collection.insertOne({
		name: `L${n}`,
		steamId: id(n),
		userId: new mongoose.Types.ObjectId(),
		...fields,
	});
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
	await player(1, { score: 90_000 });
	await player(2, { rebirth: { count: 3, spentXp: 80_000 }, score: 90_000 });
	await player(3, { score: 30_000, settings: { privateProfile: true } });
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("reads every player at once; an unknown player is left out", async () => {
	expect(await readLevelTags([id(1), id(2), id(9)])).toEqual({
		levels: { [id(1)]: LEVEL_1, [id(2)]: LEVEL_2 },
	});
	expect(await readLevelTags([])).toEqual({ levels: {} });
});

test("a private profile gives its level and nothing else", async () => {
	expect(await readLevelTags([id(3)])).toEqual({
		levels: { [id(3)]: { level: calculateLevel(30_000) } },
	});
});

test("the Contributor mark and the guild tag come with it (#766)", async () => {
	const userId = new mongoose.Types.ObjectId();
	const guildId = new mongoose.Types.ObjectId();
	const guild = {
		color: "#aa3322",
		emblem: "crown",
		name: "Demo",
		tag: "DEMO",
	};
	const repos = [{ commits: 2, repo: "titantf/titan" }];
	await player(4, { score: 90_000, userId });
	await GuildModel.collection.insertOne({ _id: guildId, ...guild });
	await GuildMemberModel.collection.insertOne({
		guildId,
		steamId: id(4),
		userId,
	});
	await AccountModel.collection.insertOne({
		accountId: "4",
		contributions: repos,
		providerId: "github",
		userId,
		username: "demo",
	});
	const { levels } = await readLevelTags([id(1), id(4)]);
	expect(levels).toEqual({
		[id(1)]: LEVEL_1,
		[id(4)]: { ...LEVEL_1, contributor: { repos }, guild },
	});
});

test("so does the worn Unusual effect of the Wardrobe (#1897)", async () => {
	const unusual = "unusual-circling-heart";
	await player(12, { score: 90_000, wardrobe: { unusual } });
	expect((await readLevelTags([id(12)])).levels).toEqual({
		[id(12)]: { ...LEVEL_1, flair: { unusual } },
	});
});

test("worn flair comes with it, only items that exist (#1604)", async () => {
	await player(10, { flair: { hat: "hat-party" }, score: 90_000 });
	await player(11, { flair: { hat: "hat-nope" }, score: 90_000 });
	expect((await readLevelTags([id(10), id(11)])).levels).toEqual({
		[id(10)]: { ...LEVEL_1, flair: { hat: "hat-party" } },
		[id(11)]: LEVEL_1,
	});
});

test("the role badge comes with it; undercover staff have none (#1502)", async () => {
	const plusUntil = new Date(Date.now() + 86_400_000);
	const staff = async (n: number, fields: Record<string, unknown>) => {
		const userId = new mongoose.Types.ObjectId();
		await UserModel.collection.insertOne({
			_id: userId,
			email: `${id(n)}@example.test`,
			name: `L${n}`,
			role: "admin",
		});
		await player(n, { score: 90_000, userId, ...fields });
	};
	await player(5, { plusUntil, score: 90_000 });
	await player(6, { plusUntil: new Date(0), score: 90_000 });
	await staff(7, { plusUntil });
	await staff(8, { settings: { undercover: true } });
	await staff(13, {});
	await staff(14, { plusUntil, settings: { undercover: true } });
	const read = await readLevelTags([5, 6, 7, 8, 13, 14].map(id));
	expect(read.levels).toEqual({
		[id(5)]: { ...LEVEL_1, badge: "plus" },
		[id(6)]: LEVEL_1,
		// Titan+ of their own beside the role: the star and the heart.
		[id(7)]: { ...LEVEL_1, badge: "admin", plus: true },
		[id(8)]: LEVEL_1,
		[id(13)]: { ...LEVEL_1, badge: "admin" },
		[id(14)]: { ...LEVEL_1, badge: "plus" },
	});
});

describe("the route", () => {
	const app = new Hono<AppEnv>().route("/", levelRoutes).onError(onError);
	const get = (ids: string) => app.request(`/?ids=${ids}`);

	test("answers a list, cached for everybody for a moment (#2581)", async () => {
		const res = await get(`${id(2)},${id(1)},${id(2)}`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("public, max-age=30");
		const { levels } = (await res.json()) as LevelTags;
		expect(Object.keys(levels).sort()).toEqual([id(1), id(2)]);
		expect(await (await app.request("/")).json()).toEqual({
			levels: {},
		});
	});

	test("takes SteamID64s only, and not too many", async () => {
		const many = (n: number) =>
			Array.from({ length: n }, (_, i) => id(i)).join(",");
		expect((await get("me")).status).toBe(400);
		expect((await get(`${id(1)},{$ne:1}`)).status).toBe(400);
		expect((await get(many(LEVEL_TAGS_MAX))).status).toBe(200);
		expect((await get(many(LEVEL_TAGS_MAX + 1))).status).toBe(400);
	});
});
