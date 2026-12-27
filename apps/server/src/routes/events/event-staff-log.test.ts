// HTTP tests of the staff log rows for events staff make or edit for someone
// else: exactly one row each, and none for the main host's own event.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	call,
	db,
	makeUser,
	staffLogs,
	type TestUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const {
	EventFeeSettingsModel,
	EventModel,
	mongoose,
	RateLimitModel,
	ServerLogModel,
} = db;

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

const body = (over: Record<string, unknown>) => ({
	endAt: at(3 * HOUR),
	startAt: at(2 * HOUR),
	title: "Game night",
	...over,
});

/** Creates the event and returns its id. */
async function created(user: TestUser, over: Record<string, unknown> = {}) {
	const res = await call("POST", "/api/events", user, body(over));
	expect(res.status).toBe(201);
	return ((await res.json()) as { id: string }).id;
}

const rename = async (user: TestUser, id: string) => {
	const change = body({ boosts: [{ text: "2X XP" }], title: "Movie night" });
	const res = await call("PATCH", `/api/events/${id}`, user, change);
	expect(res.status).toBe(200);
};

/** What the only row of the log says; it is `staff`'s and has no undo. */
async function onlyRow(staff: TestUser): Promise<string> {
	const rows = await staffLogs();
	expect(rows).toHaveLength(1);
	expect(String(rows[0]?.actorId)).toBe(staff.id);
	expect(rows[0]?.undo).toBeUndefined();
	return rows[0]?.message ?? "";
}

let player: TestUser;
let mod: TestUser;
let admin: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	// The event fee has its own tests (./event-fee.test.ts).
	await EventFeeSettingsModel.create({ gems: 0 });
	player = await makeUser();
	mod = await makeUser("mod");
	admin = await makeUser("admin");
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		RateLimitModel.deleteMany({}),
		EventModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

afterAll(tearDown, 60_000);

describe("events staff make or edit for someone else", () => {
	test("create for another host", async () => {
		await created(player);
		await created(mod);
		await created(mod, { hostId: mod.id });
		await created(admin, { system: true });
		// A player's form may send any host: theirs is ignored.
		await created(player, { hostId: mod.id });
		expect(await staffLogs()).toHaveLength(0);

		const id = await created(mod, { hostId: player.id });
		expect(await onlyRow(mod)).toContain(
			`created event "Game night" (${id}) for ${player.steamId}`
		);
	});

	test("edit", async () => {
		await rename(player, await created(player));
		await rename(admin, await created(admin));
		expect(await staffLogs()).toHaveLength(0);

		await rename(admin, await created(player));
		const row = await onlyRow(admin);
		expect(row).toContain('edited event "Game night" (');
		expect(row).toContain(`of ${player.steamId} (`);
		expect(row).toContain("title: Game night -> Movie night");
		expect(row).toContain("boosts: none -> 2X XP");
		expect(row).not.toContain("host:");
	});

	test("a co-host is not the owner: a player's edit has no row, staff's has", async () => {
		const friend = await makeUser();
		const id = await created(player, { coHostIds: [friend.id, mod.id] });
		await rename(friend, id);
		expect(await staffLogs()).toHaveLength(0);
		await rename(mod, id);
		expect(await onlyRow(mod)).toContain("Movie night");
	});
});
