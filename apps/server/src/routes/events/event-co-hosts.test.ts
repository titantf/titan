// HTTP tests of an event's co-hosts (#1148): they see it while it is pending,
// edit it, link their own contracts and find it in My events. The main host
// stays the owner: a co-host cannot delete the event, hand it over or change
// the list, only take themself off it.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	EventDetail,
	EventForEdit,
	EventPage,
} from "@hype/contracts/events";

import {
	call,
	db,
	errorCode,
	makeUser,
	type TestUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const {
	EventFeeSettingsModel,
	EventModel,
	mongoose,
	PlayerContractModel,
	RateLimitModel,
} = db;

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

const body = (over: Record<string, unknown> = {}) => ({
	endAt: at(3 * HOUR),
	startAt: at(2 * HOUR),
	title: "Shared night",
	...over,
});

const create = (user: TestUser, over: Record<string, unknown>) =>
	call("POST", "/api/events", user, body(over));

/** Creates the event and returns its id. */
async function created(user: TestUser, over: Record<string, unknown>) {
	const res = await create(user, over);
	expect(res.status).toBe(201);
	return ((await res.json()) as { id: string }).id;
}

const patch = (user: TestUser, id: string, over: Record<string, unknown>) =>
	call("PATCH", `/api/events/${id}`, user, body(over));

const view = async (user: TestUser | null, id: string) =>
	(await call("GET", `/api/events/${id}`, user)).status;

const stored = async (id: string) => {
	const event = await EventModel.findById(id).lean();
	return (event?.coHostIds ?? []).map(String);
};

const mine = async (user: TestUser) => {
	const res = await call("GET", "/api/events/mine", user);
	expect(res.status).toBe(200);
	return ((await res.json()) as EventPage).items.map((e) => e.id);
};

let host: TestUser;
let friend: TestUser;
let second: TestUser;
let stranger: TestUser;
let mod: TestUser;
let admin: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	// The event fee has its own tests (./event-fee.test.ts).
	await EventFeeSettingsModel.create({ gems: 0 });
	host = await makeUser();
	friend = await makeUser();
	second = await makeUser();
	stranger = await makeUser();
	mod = await makeUser("mod");
	admin = await makeUser("admin");
}, 60_000);

// A player may post five events an hour; each test starts fresh.
beforeEach(async () => {
	await RateLimitModel.deleteMany({});
	await EventModel.deleteMany({});
});

afterAll(tearDown, 60_000);

describe("what a co-host may do", () => {
	test("see the event while it is pending, others may not", async () => {
		const id = await created(host, { coHostIds: [friend.id] });
		expect(await view(friend, id)).toBe(200);
		expect(await view(host, id)).toBe(200);
		expect(await view(stranger, id)).toBe(404);
		expect(await view(null, id)).toBe(404);
	});

	test("edit it: it goes back to review and keeps its main host", async () => {
		const id = await created(host, { coHostIds: [friend.id] });
		await EventModel.updateOne({ _id: id }, { pending: false });
		const form = await call("GET", `/api/events/${id}/edit`, friend);
		expect(form.status).toBe(200);
		const values = (await form.json()) as EventForEdit;
		expect(values.coHostIds).toEqual([friend.id]);
		expect(values.coHosts.map((p) => p.userId)).toEqual([friend.id]);

		const res = await patch(friend, id, { title: "Renamed night" });
		expect(res.status).toBe(200);
		const event = await EventModel.findById(id).lean();
		expect(event?.title).toBe("Renamed night");
		expect(event?.pending).toBe(true);
		expect(String(event?.hostId)).toBe(host.id);
		expect((await patch(stranger, id, {})).status).toBe(403);
	});

	test("link their own contract, not someone else's", async () => {
		const id = await created(host, { coHostIds: [friend.id] });
		const contractOf = async (author: TestUser) => {
			const doc = await PlayerContractModel.create({
				authorId: author.id,
				authorSteamId: author.steamId,
				contractId: new mongoose.Types.ObjectId(),
				durationDays: 7,
				escrowCents: 6000,
				feeCents: 300,
				name: "Rocket Practice",
				poolCents: 6000,
				rewardCents: 2000,
				runLimitHours: 24,
				slots: 3,
				status: "live",
			});
			return String(doc._id);
		};
		const own = await contractOf(friend);
		expect((await patch(friend, id, { contractIds: [own] })).status).toBe(200);
		const event = await EventModel.findById(id).lean();
		expect((event?.contractIds ?? []).map(String)).toEqual([own]);

		const theirs = await contractOf(stranger);
		const refused = await patch(friend, id, { contractIds: [own, theirs] });
		expect(refused.status).toBe(403);
	});

	test("find it in My events until it is deleted", async () => {
		const id = await created(host, { coHostIds: [friend.id] });
		expect(await mine(friend)).toEqual([id]);
		expect(await mine(host)).toEqual([id]);
		expect(await mine(stranger)).toEqual([]);

		await EventModel.updateOne({ _id: id }, { deleted: true });
		expect(await mine(friend)).toEqual([]);
		expect(await mine(host)).toEqual([id]);
		expect(await view(friend, id)).toBe(404);
		expect((await patch(friend, id, {})).status).toBe(403);
	});
});

describe("what a co-host may not do", () => {
	test("delete the event", async () => {
		const id = await created(host, { coHostIds: [friend.id] });
		const res = await call("POST", `/api/events/${id}/delete`, friend, {});
		expect(res.status).toBe(403);
		expect((await EventModel.findById(id).lean())?.deleted).toBe(false);
	});

	test("add or remove other co-hosts", async () => {
		const id = await created(host, { coHostIds: [friend.id, second.id] });
		for (const coHostIds of [
			[friend.id],
			[friend.id, second.id, stranger.id],
			[stranger.id],
			[],
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after another
			const res = await patch(friend, id, { coHostIds });
			expect(res.status).toBe(403);
			expect(await errorCode(res)).toBe("FORBIDDEN");
		}
		expect(await stored(id)).toEqual([friend.id, second.id]);
	});

	test("become the main host, not even as a moderator", async () => {
		const id = await created(host, { coHostIds: [friend.id, mod.id] });
		expect((await patch(friend, id, { hostId: friend.id })).status).toBe(200);
		expect((await patch(mod, id, { hostId: mod.id })).status).toBe(403);
		expect((await patch(mod, id, { hostId: host.id })).status).toBe(200);
		const event = await EventModel.findById(id).lean();
		expect(String(event?.hostId)).toBe(host.id);
	});
});

describe("taking yourself off", () => {
	test("removes only that and leaves the event public", async () => {
		const id = await created(host, { coHostIds: [friend.id, second.id] });
		await EventModel.updateOne({ _id: id }, { pending: false });
		const res = await patch(friend, id, {
			coHostIds: [second.id],
			title: "Not saved",
		});
		expect(res.status).toBe(200);
		const event = await EventModel.findById(id).lean();
		expect((event?.coHostIds ?? []).map(String)).toEqual([second.id]);
		expect(event?.title).toBe("Shared night");
		expect(event?.pending).toBe(false);
		expect((await patch(friend, id, {})).status).toBe(403);
	});

	test("covers every date of a series", async () => {
		const id = await created(admin, {
			coHostIds: [friend.id],
			repeatEnd: at(15 * 24 * HOUR),
			repeatInterval: "week",
		});
		const res = await patch(friend, id, { coHostIds: [] });
		expect(res.status).toBe(200);
		expect(await EventModel.countDocuments({ parentId: id })).toBeGreaterThan(
			0
		);
		expect(await EventModel.countDocuments({ coHostIds: friend.id })).toBe(0);
	});
});

describe("a series whose first date is cancelled (#6097)", () => {
	const weekly = { repeatEnd: at(15 * 24 * HOUR), repeatInterval: "week" };
	let first: string;
	let next: string;

	const cancel = async (all: boolean) => {
		const path = `/api/events/${first}/delete`;
		const res = await call("POST", path, admin, { all, reason: "No host" });
		expect(res.status).toBe(200);
	};

	beforeEach(async () => {
		first = await created(admin, { ...weekly, coHostIds: [friend.id] });
		const later = await EventModel.findOne({ parentId: first })
			.sort({ startAt: 1 })
			.lean();
		next = String(later?._id);
		await cancel(false);
	});

	test("a co-host edits it and lands on a date they may open", async () => {
		const page = await call("GET", `/api/events/${next}`, friend);
		const { permissions } = (await page.json()) as EventDetail;
		expect(permissions.canEdit).toBe(true);
		const form = await call("GET", `/api/events/${next}/edit`, friend);
		expect(form.status).toBe(200);

		const { id } = (await form.json()) as EventForEdit;
		const res = await patch(friend, id, { title: "Renamed night" });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ id: next, pending: true });
		expect(await view(friend, next)).toBe(200);
		const row = await EventModel.findById(next).lean();
		expect(row?.title).toBe("Renamed night");
		expect((await patch(stranger, id, {})).status).toBe(403);
	});

	test("a co-host finds it in My events and can leave it", async () => {
		expect(await mine(friend)).toEqual([next]);
		expect(await mine(admin)).toEqual([first]);
		expect((await patch(friend, first, { coHostIds: [] })).status).toBe(200);
		expect(await EventModel.countDocuments({ coHostIds: friend.id })).toBe(0);
		expect(await mine(friend)).toEqual([]);
	});

	test("with no date left it is closed to them", async () => {
		await cancel(true);
		const form = await call("GET", `/api/events/${next}/edit`, friend);
		expect(form.status).toBe(403);
		expect((await patch(friend, next, {})).status).toBe(403);
		expect(await mine(friend)).toEqual([]);
	});
});

describe("the list", () => {
	test("an edit without the field keeps it, an empty one clears it", async () => {
		const id = await created(host, { coHostIds: [friend.id] });
		expect((await patch(host, id, {})).status).toBe(200);
		expect(await stored(id)).toEqual([friend.id]);
		expect((await patch(host, id, { coHostIds: [] })).status).toBe(200);
		expect(await stored(id)).toEqual([]);
	});

	test("takes four players, without repeats and the main host", async () => {
		const id = await created(host, {
			coHostIds: [friend.id, host.id, friend.id],
		});
		expect(await stored(id)).toEqual([friend.id]);
		const five = Array.from({ length: 5 }, () =>
			String(new mongoose.Types.ObjectId())
		);
		expect((await patch(host, id, { coHostIds: five })).status).toBe(400);
	});

	test("refuses someone who is not a player here", async () => {
		const nobody = String(new mongoose.Types.ObjectId());
		const res = await create(host, { coHostIds: [friend.id, nobody] });
		expect(res.status).toBe(404);
		expect(await errorCode(res)).toBe("NOT_FOUND");
		expect(await EventModel.countDocuments({})).toBe(0);
	});

	test("a co-host who becomes the main host leaves it", async () => {
		const id = await created(admin, {
			coHostIds: [friend.id, second.id],
			hostId: host.id,
		});
		expect((await patch(admin, id, { hostId: friend.id })).status).toBe(200);
		expect(await stored(id)).toEqual([second.id]);
	});

	test("is on every date of a series and on the event page", async () => {
		const id = await created(admin, {
			repeatEnd: at(15 * 24 * HOUR),
			repeatInterval: "week",
		});
		const res = await patch(admin, id, {
			coHostIds: [friend.id, second.id],
			repeatEnd: at(15 * 24 * HOUR),
			repeatInterval: "week",
		});
		expect(res.status).toBe(200);
		const child = await EventModel.findOne({ parentId: id }).lean();
		const page = await call("GET", `/api/events/${child?._id}`, null);
		expect(page.status).toBe(200);
		const { coHosts = [], event } = (await page.json()) as EventDetail;
		expect(coHosts.map((p) => p.userId)).toEqual([friend.id, second.id]);
		expect(event.host?.userId).toBe(admin.id);
	});
});
