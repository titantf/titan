// The change-stream rev watcher: website writes (bans, purchases, Titan+ …)
// bump the affected players' section revs so plugins refetch within ~1 s.
// handleChange is checked with synthetic change events; startRevWatcher
// against the replica set, including a resume after a restart.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";

import {
	BanModel,
	GamePlayerRevModel,
	GameRevCursorModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { setupGameTests } from "../testing/setup";
import { handleChange } from "./rev-changes";
import type { RevWatcher } from "./rev-watcher";
import { startRevWatcher } from "./rev-watcher";

let seq = 0;
const nextSteamId = () => {
	seq += 1;
	return String(76_561_198_500_000_000n + BigInt(seq));
};

const revsOf = async (steamId: string) =>
	(
		await GamePlayerRevModel.findOne({ steamId }).lean<{
			revs?: Record<string, string>;
		}>()
	)?.revs ?? {};

const ts = (t: number, i = 1) => ({ i, t });

beforeAll(async () => {
	await setupGameTests(["GameRevCursor", "GamePlayerRev", "Ban"]);
}, 120_000);

describe("handleChange", () => {
	test("an update of a watched field bumps the watch's sections with $max", async () => {
		const steamId = nextSteamId();
		await handleChange({
			_id: {},
			clusterTime: ts(1_800_000_000, 5),
			fullDocument: { steamId },
			ns: { coll: "profiles" },
			operationType: "update",
			updateDescription: { updatedFields: { plusUntil: new Date() } },
		});
		expect((await revsOf(steamId)).roles).toBe("1800000000000005");
		// An older change never lowers the rev.
		await handleChange({
			_id: {},
			clusterTime: ts(1_700_000_000, 9),
			fullDocument: { steamId },
			ns: { coll: "profiles" },
			operationType: "update",
			updateDescription: { updatedFields: { plusUntil: new Date() } },
		});
		expect((await revsOf(steamId)).roles).toBe("1800000000000005");
	});

	test("an update of an unwatched field (or a look-alike prefix) bumps nothing", async () => {
		const steamId = nextSteamId();
		for (const field of ["unwatchedField", "plusUntilX", "stat"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential events
			await handleChange({
				_id: {},
				clusterTime: ts(1_800_000_000),
				fullDocument: { steamId },
				ns: { coll: "profiles" },
				operationType: "update",
				updateDescription: { updatedFields: { [field]: 1 } },
			});
		}
		expect(await GamePlayerRevModel.exists({ steamId })).toBeNull();
	});

	test("a dotted sub-field of a watched field matches; inserts always bump", async () => {
		const steamId = nextSteamId();
		await handleChange({
			_id: {},
			clusterTime: ts(1_800_000_100),
			fullDocument: { _id: "u1", steamId },
			ns: { coll: "user" },
			operationType: "update",
			updateDescription: { updatedFields: { "banExpires.sub": 1 } },
		});
		const revs = await revsOf(steamId);
		expect(revs.bans).toBe("1800000100000001");
		expect(revs.roles).toBe("1800000100000001");

		const other = nextSteamId();
		await handleChange({
			_id: {},
			clusterTime: ts(1_800_000_200),
			fullDocument: { steamId: other },
			ns: { coll: "bans" },
			operationType: "insert",
		});
		expect((await revsOf(other)).bans).toBe("1800000200000001");
		expect((await revsOf(other)).roles).toBeUndefined();
	});

	test("a key with only a userId is mapped to the profile's steamId", async () => {
		const steamId = nextSteamId();
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({ name: "rev", steamId, userId });
		await handleChange({
			_id: {},
			clusterTime: ts(1_800_000_301),
			fullDocument: { _id: String(userId) },
			ns: { coll: "user" },
			operationType: "update",
			updateDescription: { updatedFields: { banned: true } },
		});
		expect((await revsOf(steamId)).bans).toBe("1800000301000001");
		// No profile for the user → nothing to bump.
		const before = await GamePlayerRevModel.countDocuments({});
		await handleChange({
			_id: {},
			clusterTime: ts(1_800_000_302),
			fullDocument: { _id: String(new mongoose.Types.ObjectId()) },
			ns: { coll: "user" },
			operationType: "update",
			updateDescription: { updatedFields: { banned: true } },
		});
		expect(await GamePlayerRevModel.countDocuments({})).toBe(before);
	});

	test("unknown collections and events without a cluster time are ignored", async () => {
		const steamId = nextSteamId();
		await handleChange({
			_id: {},
			clusterTime: ts(1_800_000_000),
			fullDocument: { steamId },
			ns: { coll: "forum_threads" },
			operationType: "insert",
		});
		await handleChange({
			_id: {},
			fullDocument: { steamId },
			ns: { coll: "bans" },
			operationType: "insert",
		});
		expect(await GamePlayerRevModel.exists({ steamId })).toBeNull();
	});
});

describe("startRevWatcher", () => {
	let watcher: RevWatcher | null = null;
	afterEach(async () => {
		await watcher?.close();
		watcher = null;
	});

	async function eventually(check: () => Promise<boolean>, ms = 15_000) {
		const until = Date.now() + ms;
		while (Date.now() < until) {
			// biome-ignore lint/performance/noAwaitInLoops: polling
			if (await check()) {
				return;
			}
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		throw new Error("timed out waiting for the rev watcher");
	}

	test("website writes bump revs; a change made while stopped is applied after a restart", async () => {
		const errors: unknown[] = [];
		const log = (msg: string, err?: unknown) => errors.push([msg, err]);
		await GameRevCursorModel.deleteMany({});
		watcher = await startRevWatcher(log);
		expect(watcher?.state()).toBe("running");

		const banned = nextSteamId();
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: banned,
		});
		// db.watch() opens its cursor lazily: touch the ban until the stream sees it.
		await eventually(async () => {
			if ((await revsOf(banned)).bans) {
				return true;
			}
			await BanModel.updateOne(
				{ steamId: banned },
				{ $set: { reason: `test ${Date.now()}` } }
			);
			return false;
		});
		await eventually(async () =>
			Boolean(await GameRevCursorModel.exists({ resumeToken: { $ne: null } }))
		);

		// An insert bumps every watch of the collection.
		const plus = nextSteamId();
		await ProfileModel.collection.insertOne({
			name: "plus",
			steamId: plus,
			userId: new mongoose.Types.ObjectId(),
		});
		await eventually(async () => Boolean((await revsOf(plus)).roles));
		const before = await revsOf(plus);

		await watcher?.close();
		expect(watcher?.state()).toBe("unavailable");
		watcher = null;

		// While stopped: a Titan+ change (watched) and an unwatched field.
		await ProfileModel.collection.updateOne(
			{ steamId: plus },
			{ $set: { plusUntil: new Date(Date.now() + 3_600_000) } }
		);
		await ProfileModel.collection.updateOne(
			{ steamId: plus },
			{ $set: { unwatchedField: 5 } }
		);
		const cleared = nextSteamId();
		await BanModel.create({ permanent: true, reason: "x", steamId: cleared });
		expect(await revsOf(plus)).toEqual(before);
		expect(await GamePlayerRevModel.exists({ steamId: cleared })).toBeNull();

		watcher = await startRevWatcher(log);
		await eventually(
			async () => ((await revsOf(plus)).roles ?? "") > (before.roles ?? "")
		);
		await eventually(async () => Boolean((await revsOf(cleared)).bans));
		const after = await revsOf(plus);
		// Only the Titan+ watch (roles) moved; e.g. the wallet rev did not.
		expect(after.wallet).toBe(before.wallet);
		expect(errors).toEqual([]);
	}, 60_000);
});
