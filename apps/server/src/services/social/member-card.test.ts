// Titan 3 numbers (#967): players are numbered in order of their first Titan 3
// activity (sign-in session, device list, game server join or presence) on
// or after the launch, then `_id` for a tie. Legacy, empty, 1970 and
// pre-launch dates never count, `createdAt` is never used, a number is never
// changed or reused, and new players take the next number atomically.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/social/member-card.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { memberFinish, padMemberNumber } from "@hype/contracts/member-card";
import {
	DeviceSessionModel,
	GamePresenceModel,
	MEMBER_COUNTER_ID,
	MemberNumberCounterModel,
	mongoose,
	ProfileModel,
	ServerConnectModel,
	SessionModel,
	UserModel,
} from "@hype/db";
import {
	MEMBER_NUMBERS_MIGRATION_ID,
	recordTitan3Activity,
	TITAN3_LAUNCH_AT,
	titan3ActivityAt,
} from "@hype/db/lib/member-numbers";
import {
	HOOK_GRACE_MS,
	numberMembers,
} from "@hype/db/lib/member-numbers-sweep";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { memberCardOf } from "./member-card";

type Id = mongoose.Types.ObjectId;

const markers = () => mongoose.connection.collection("data_migrations");
/** Minutes after the launch. */
const at = (minutes: number) =>
	new Date(TITAN3_LAUNCH_AT.getTime() + minutes * 60_000);
const NOW = at(24 * 60);
let nextSteam = 76_561_198_000_000_001n;

/** A user row as Better Auth's Steam sign-in writes it (or the import did). */
async function player(extra: Record<string, unknown> = {}) {
	const steamId = String(nextSteam);
	nextSteam += 1n;
	const user = await UserModel.collection.insertOne({
		createdAt: new Date(0),
		email: `${steamId}@steam.invalid`,
		emailVerified: false,
		name: `Player ${steamId.slice(-3)}`,
		role: "user",
		steamId,
		updatedAt: new Date(0),
		...extra,
	});
	return { _id: user.insertedId, steamId };
}

type Player = Awaited<ReturnType<typeof player>>;

const signedIn = (p: Player, createdAt: Date | null, extra = {}) =>
	SessionModel.collection.insertOne({
		createdAt,
		expiresAt: at(90 * 24 * 60),
		token: new mongoose.Types.ObjectId().toHexString(),
		updatedAt: createdAt,
		userId: p._id,
		...extra,
	});

const device = (p: Player, createdAt: Date | null, extra = {}) =>
	DeviceSessionModel.collection.insertOne({
		createdAt,
		steamId: p.steamId,
		userId: p._id,
		...extra,
	});

const joined = (p: Player, createdAt: Date, extra = {}) =>
	ServerConnectModel.collection.insertOne({
		createdAt,
		map: "pl_upward",
		steamId: p.steamId,
		...extra,
	});

const presence = (p: Player, startedAt: Date) =>
	GamePresenceModel.collection.insertOne({
		installId: "install-1",
		lastSeenAt: startedAt,
		sessionId: new mongoose.Types.ObjectId().toHexString(),
		startedAt,
		steamId: p.steamId,
		userId: p._id,
	});

async function numberOf(id: Id) {
	const row = await UserModel.findById(id)
		.select({ titan3FirstSeenAt: 1, titan3Number: 1 })
		.lean();
	return row?.titan3Number ?? null;
}

const counter = () =>
	MemberNumberCounterModel.findById(MEMBER_COUNTER_ID).lean();

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			SessionModel,
			DeviceSessionModel,
			ServerConnectModel,
			GamePresenceModel,
			MemberNumberCounterModel,
		].map((model) => model.collection.deleteMany({}))
	);
	await markers().deleteMany({});
});

describe("activity dates", () => {
	test("only valid dates from the launch on, never in the future", () => {
		const now = at(60);
		expect(titan3ActivityAt(at(0), now)).toEqual(at(0));
		expect(titan3ActivityAt(at(59), now)).toEqual(at(59));
		expect(
			titan3ActivityAt(new Date(TITAN3_LAUNCH_AT.getTime() - 1), now)
		).toBeNull();
		expect(titan3ActivityAt(new Date(0), now)).toBeNull();
		expect(titan3ActivityAt(new Date(Number.NaN), now)).toBeNull();
		expect(titan3ActivityAt(null, now)).toBeNull();
		expect(titan3ActivityAt(undefined, now)).toBeNull();
		expect(titan3ActivityAt("", now)).toBeNull();
		expect(titan3ActivityAt(at(0).toISOString(), now)).toBeNull();
		expect(titan3ActivityAt(at(24 * 60), now)).toBeNull();
	});

	test("the launch is 13 Dec 2026, 13:00 SGT", () => {
		expect(TITAN3_LAUNCH_AT.toISOString()).toBe("2026-12-13T05:00:00.000Z");
	});
});

describe("backfill", () => {
	test("numbers by first activity across the logs, then _id for a tie", async () => {
		const web = await player();
		const game = await player();
		const launcher = await player();
		const tieA = await player();
		const tieB = await player();
		const both = await player();
		await signedIn(web, at(30));
		await joined(game, at(10), { userId: game._id });
		await presence(game, at(10));
		await device(launcher, at(20));
		await signedIn(tieA, at(40));
		await joined(tieB, at(40)); // no userId: matched by SteamID
		// The earliest of several activities wins.
		await signedIn(both, at(50));
		await presence(both, at(5));

		const run = await numberMembers({ now: NOW });
		expect(run).toMatchObject({ numbered: 6, ready: true, total: 6 });
		expect(await numberOf(both._id)).toBe(1);
		expect(await numberOf(game._id)).toBe(2);
		expect(await numberOf(launcher._id)).toBe(3);
		expect(await numberOf(web._id)).toBe(4);
		expect(await numberOf(tieA._id)).toBe(5);
		expect(await numberOf(tieB._id)).toBe(6);
		const row = await UserModel.findById(both._id).lean();
		expect(row?.titan3FirstSeenAt).toEqual(at(5));
		expect(
			await markers().findOne({ _id: MEMBER_NUMBERS_MIGRATION_ID as never })
		).toMatchObject({ changed: 6 });

		// Idempotent: a second run changes nothing.
		const again = await numberMembers({
			now: new Date(NOW.getTime() + 60_000),
		});
		expect(again).toMatchObject({ numbered: 0, ready: true, total: 6 });
		expect(await numberOf(both._id)).toBe(1);
	});

	test("the launch cutoff: activity before it does not count", async () => {
		const early = await player({ createdAt: at(-60 * 24 * 365) });
		const tester = await player();
		const later = await player();
		await signedIn(early, at(-60)); // preflight, before the launch
		await joined(early, at(-1), { userId: early._id });
		await signedIn(tester, at(-5));
		await signedIn(tester, at(90)); // back after the launch
		await signedIn(later, at(1));

		const run = await numberMembers({ now: NOW });
		expect(run.total).toBe(2);
		expect(await numberOf(early._id)).toBeNull();
		expect(await numberOf(later._id)).toBe(1);
		expect(await numberOf(tester._id)).toBe(2);
		const row = await UserModel.findById(tester._id).lean();
		expect(row?.titan3FirstSeenAt).toEqual(at(90));
	});

	test("legacy, empty and 1970 dates never count; createdAt is never used", async () => {
		const legacy = await player({ createdAt: at(30) });
		const empty = await player();
		const real = await player({ createdAt: new Date(0) });
		const demo = await player({ image: "/demo/avatars/01.svg" });
		const noSteam = await player({ steamId: null });
		// Imported legacy rows carry `legacyId`, whatever their date.
		await device(legacy, at(5), { legacyId: 101 });
		await joined(legacy, at(6), { legacyId: 202, userId: legacy._id });
		await signedIn(empty, null);
		await device(empty, null);
		await signedIn(empty, new Date(0));
		await signedIn(real, at(15));
		await signedIn(demo, at(1));
		await signedIn(noSteam, at(2));

		const run = await numberMembers({ now: NOW });
		expect(run).toMatchObject({ numbered: 1, skipped: 2, total: 1 });
		expect(await numberOf(real._id)).toBe(1);
		expect(
			await Promise.all(
				[legacy, empty, demo, noSteam].map((p) => numberOf(p._id))
			)
		).toEqual([null, null, null, null]);
	});

	test("retires the createdAt numbering", async () => {
		const old = await player({ memberNumber: 1 });
		await MemberNumberCounterModel.collection.insertOne({
			_id: "titan3" as never,
			ready: true,
			seq: 1,
		});
		await signedIn(old, at(3));
		await numberMembers({ now: NOW });
		const row = await UserModel.collection.findOne({ _id: old._id });
		expect(row?.memberNumber).toBeUndefined();
		expect(row?.titan3Number).toBe(1);
		expect(
			await MemberNumberCounterModel.collection.findOne({
				_id: "titan3" as never,
			})
		).toBeNull();
	});

	test("an aborted backfill is not ready; the next run carries on in order", async () => {
		const a = await player();
		const b = await player();
		await signedIn(a, at(1));
		await signedIn(b, at(2));
		const aborted = new AbortController();
		aborted.abort();
		const run = await numberMembers({ now: NOW, signal: aborted.signal });
		expect(run).toMatchObject({ numbered: 0, ready: false });
		await numberMembers({ now: NOW });
		expect(await numberOf(a._id)).toBe(1);
		expect(await numberOf(b._id)).toBe(2);
	});
});

describe("next number", () => {
	test("waits for the backfill, then the next number at the first activity", async () => {
		const old = await player();
		const early = await player();
		await signedIn(old, at(1));
		// Not ready yet: the hook keeps the date and leaves the number.
		expect(await recordTitan3Activity(early._id, at(2))).toBeNull();
		await numberMembers({ now: NOW });
		expect(await numberOf(old._id)).toBe(1);
		expect(await numberOf(early._id)).toBe(2);

		const fresh = await player();
		const first = await recordTitan3Activity(fresh._id);
		expect(first).toBe(3);
		// Again, or with an older date: never changed.
		expect(await recordTitan3Activity(fresh._id, at(0))).toBe(3);
		expect(await recordTitan3Activity(fresh._id, new Date(0))).toBeNull();
		const demo = await player({ image: "/demo/avatars/02.svg" });
		expect(await recordTitan3Activity(demo._id)).toBeNull();
		expect(await counter()).toMatchObject({ seq: 3 });
	});

	test("atomic: players at once get distinct numbers, no gaps", async () => {
		await numberMembers({ now: NOW });
		const players = await Promise.all(
			Array.from({ length: 12 }, () => player())
		);
		// Each player twice at once: still one number each.
		const numbers = await Promise.all(
			[...players, ...players].map((p) => recordTitan3Activity(p._id))
		);
		const given = await Promise.all(players.map((p) => numberOf(p._id)));
		expect(new Set(given).size).toBe(12);
		expect([...given].sort((x, y) => (x ?? 0) - (y ?? 0))).toEqual(
			Array.from({ length: 12 }, (_, i) => i + 1)
		);
		expect(numbers.slice(0, 12)).toEqual(numbers.slice(12));
		expect(await counter()).toMatchObject({ seq: 12 });
		expect(
			await UserModel.collection.countDocuments({
				titan3Number: { $type: "number" },
			})
		).toBe(12);
	});

	test("the sweep numbers a player the hooks missed; numbers never reused", async () => {
		const a = await player();
		const b = await player();
		await signedIn(a, at(1));
		await signedIn(b, at(2));
		await numberMembers({ now: at(10) });
		await UserModel.deleteOne({ _id: b._id });
		const c = await player();
		expect(await recordTitan3Activity(c._id)).toBe(3);

		const missed = await player();
		await signedIn(missed, new Date(Date.now() - HOOK_GRACE_MS - 60_000));
		const sweep = await numberMembers({ now: new Date() });
		expect(sweep.numbered).toBe(1);
		expect(await numberOf(missed._id)).toBe(4);
		expect(await numberOf(a._id)).toBe(1);
		expect(await counter()).toMatchObject({ ready: true, seq: 4 });
	});
});

describe("member card", () => {
	test("number, finish, first played, plain name and role; private hides the date", async () => {
		const user = await player();
		await ProfileModel.collection.insertOne({
			name: "<#ff0000>Scout",
			steamId: user.steamId,
			userId: user._id,
		});
		// Not numbered yet: no number and no date, never 1970.
		expect(await memberCardOf(user.steamId)).toMatchObject({
			finish: null,
			firstPlayedAt: null,
			number: null,
		});
		await signedIn(user, at(1));
		await numberMembers({ now: NOW });
		expect(await memberCardOf(user.steamId)).toEqual({
			finish: "gold",
			firstPlayedAt: at(1).toISOString(),
			name: "Scout",
			number: 1,
			role: "Player",
			steamId: user.steamId,
			total: 1,
		});
		await ProfileModel.updateOne(
			{ steamId: user.steamId },
			{ $set: { "settings.privateProfile": true } }
		);
		expect((await memberCardOf(user.steamId)).firstPlayedAt).toBeNull();
	});

	test("undercover staff have no staff role on it (#1242)", async () => {
		const user = await player({ role: "admin" });
		await ProfileModel.collection.insertOne({
			name: "Quiet",
			steamId: user.steamId,
			userId: user._id,
		});
		const roleWith = async (fields: Record<string, unknown>) => {
			await ProfileModel.updateOne({ steamId: user.steamId }, { $set: fields });
			return (await memberCardOf(user.steamId)).role;
		};
		expect(await roleWith({})).toBe("Admin");
		expect(await roleWith({ "settings.undercover": true })).toBe("Player");
		expect(
			await roleWith({ plusUntil: new Date(Date.now() + 86_400_000) })
		).toBe("Titan+");
	});

	test("finish by number and zero padding", () => {
		expect([1, 100, 101, 1000, 1001].map(memberFinish)).toEqual([
			"gold",
			"gold",
			"silver",
			"silver",
			"steel",
		]);
		expect([7, 42, 999, 12_345].map(padMemberNumber)).toEqual([
			"007",
			"042",
			"999",
			"12345",
		]);
	});
});
