// HTTP checks of the admin feature flag routes (/api/admin/flags), which the
// admin console's "Feature flags" page reads and switches: admin+ only,
// registered keys only, the stored override, the staff log, and the public
// read (/api/core/flags) following the switch.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	FeatureFlagModel,
	IdempotencyRecordModel,
	mongoose,
	ProfileModel,
	ServerLogModel,
	UserModel,
} = await import("@hype/db");
const { routeHarness } = await import("../../testing/route-harness");
const { createTestClient } = await import("../../testing/test-client");
const { clearFlagsCache } = await import("../../services/core/flags");
const { FEATURE_FLAG_KEYS, FEATURE_FLAGS } = await import(
	"@hype/contracts/flag-registry"
);

const { app, makeUser, origin } = await routeHarness();
const call = createTestClient(app, { origin });

type Player = Awaited<ReturnType<typeof makeUser>>;
let player: Player;
let mod: Player;
let admin: Player;
let root: Player;

interface FlagRow {
	default: boolean;
	enabled: boolean;
	key: string;
	updatedAt: string | null;
	updatedBy: string | null;
}

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			IdempotencyRecordModel,
			FeatureFlagModel,
			ServerLogModel,
		].map((m) => m.init())
	);
	player = await makeUser("flags-player");
	mod = await makeUser("flags-mod", "mod");
	admin = await makeUser("flags-admin", "admin");
	root = await makeUser("flags-root", "root");
	clearFlagsCache();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("GET /api/admin/flags", () => {
	test("admins and root get every registered flag with its default", async () => {
		for (const user of [admin, root]) {
			// biome-ignore lint/performance/noAwaitInLoops: two callers, one request each
			const res = await call("GET", "/api/admin/flags", { user });
			expect(res.status).toBe(200);
			const { items } = (await res.json()) as { items: FlagRow[] };
			expect(items.map((f) => f.key)).toEqual([...FEATURE_FLAG_KEYS]);
			for (const flag of items) {
				const def = FEATURE_FLAGS[flag.key as keyof typeof FEATURE_FLAGS];
				expect(flag).toMatchObject({
					default: def.default,
					enabled: def.default,
					updatedAt: null,
					updatedBy: null,
				});
			}
		}
	});

	test("signed out 401, players and moderators 403", async () => {
		expect((await call("GET", "/api/admin/flags")).status).toBe(401);
		for (const user of [player, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: two callers, one request each
			expect((await call("GET", "/api/admin/flags", { user })).status).toBe(
				403
			);
		}
	});
});

describe("PUT /api/admin/flags/:key", () => {
	test("an admin switches a flag: stored, logged, public read follows", async () => {
		const res = await call("PUT", "/api/admin/flags/wardrobe", {
			body: { enabled: false },
			user: admin,
		});
		expect(res.status).toBe(200);
		const flag = (await res.json()) as FlagRow;
		expect(flag).toMatchObject({
			enabled: false,
			key: "wardrobe",
			updatedBy: admin.id,
		});
		expect(typeof flag.updatedAt).toBe("string");

		const list = (await (
			await call("GET", "/api/admin/flags", { user: admin })
		).json()) as { items: FlagRow[] };
		expect(list.items.find((f) => f.key === "wardrobe")?.enabled).toBe(false);

		const publicRead = await call("GET", "/api/core/flags");
		expect(
			((await publicRead.json()) as Record<string, boolean>).wardrobe
		).toBe(false);

		const logs = await ServerLogModel.find({ actorId: admin.id }).lean();
		expect(logs.map((l) => l.message).join("\n")).toContain(
			"turned the wardrobe feature flag off"
		);

		await call("PUT", "/api/admin/flags/wardrobe", {
			body: { enabled: true },
			user: admin,
		});
		clearFlagsCache();
	});

	test("signed out 401, players and moderators 403, unknown keys and bad bodies 400, no key 400", async () => {
		expect(
			(
				await call("PUT", "/api/admin/flags/wardrobe", {
					body: { enabled: false },
				})
			).status
		).toBe(401);
		for (const user of [player, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: two callers, one request each
			const res = await call("PUT", "/api/admin/flags/wardrobe", {
				body: { enabled: false },
				user,
			});
			expect(res.status).toBe(403);
		}
		const stored = await FeatureFlagModel.findOne({ key: "wardrobe" }).lean();
		expect(stored?.enabled ?? true).toBe(true);
		expect(
			(
				await call("PUT", "/api/admin/flags/not-a-flag", {
					body: { enabled: false },
					user: admin,
				})
			).status
		).toBe(400);
		expect(
			(
				await call("PUT", "/api/admin/flags/wardrobe", {
					body: { enabled: "no" },
					user: admin,
				})
			).status
		).toBe(400);
		expect(
			(
				await call("PUT", "/api/admin/flags/wardrobe", {
					body: { enabled: true },
					key: null,
					user: admin,
				})
			).status
		).toBe(400);
		expect(await FeatureFlagModel.countDocuments({ key: "not-a-flag" })).toBe(
			0
		);
	});
});
