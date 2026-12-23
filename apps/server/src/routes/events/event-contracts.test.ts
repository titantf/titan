// HTTP tests of the Workshop contracts linked to an event (#1148): a host
// links only their own open contracts, staff link any, contracts already on
// the event survive another editor's save, and a contract that waits for
// review shows to its author and staff only. The list to copy from has the
// player's own past events, with no contract they could not see anyway.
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
	PastEventContractsResult,
} from "@hype/contracts/events";
import type { PlayerContractStatus } from "@hype/contracts/player-contract-rules";

import {
	call,
	db,
	errorCode,
	makeUser,
	type TestUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const { EventModel, mongoose, PlayerContractModel, RateLimitModel } = db;

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

const body = (over: Record<string, unknown> = {}) => ({
	endAt: at(3 * HOUR),
	startAt: at(2 * HOUR),
	title: "Contract night",
	...over,
});

/** A contract of `author` straight in the database; returns its id. */
async function contract(
	author: TestUser,
	status: PlayerContractStatus = "live",
	name = "Rocket Practice"
): Promise<string> {
	const doc = await PlayerContractModel.create({
		authorId: author.id,
		authorSteamId: author.steamId,
		contractId: new mongoose.Types.ObjectId(),
		durationDays: 7,
		escrowCents: 6000,
		feeCents: 300,
		name,
		poolCents: 6000,
		rewardCents: 2000,
		runLimitHours: 24,
		slots: 3,
		status,
	});
	return String(doc._id);
}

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

const linked = async (id: string) => {
	const event = await EventModel.findById(id).lean();
	return (event?.contractIds ?? []).map(String);
};

const shown = async (id: string, viewer: TestUser | null) => {
	const res = await call("GET", `/api/events/${id}`, viewer);
	expect(res.status).toBe(200);
	const { contracts = [] } = (await res.json()) as EventDetail;
	return contracts.map((c) => c.id);
};

let host: TestUser;
let other: TestUser;
let mod: TestUser;
let admin: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	host = await makeUser();
	other = await makeUser();
	mod = await makeUser("mod");
	admin = await makeUser("admin");
}, 60_000);

// A player may post five events an hour; each test starts fresh.
beforeEach(async () => {
	await RateLimitModel.deleteMany({});
});

afterAll(tearDown, 60_000);

describe("who may link a contract", () => {
	test("a player links their own live and pending contracts", async () => {
		const live = await contract(host);
		const pending = await contract(host, "pending");
		const id = await created(host, { contractIds: [pending, live, live] });
		expect(await linked(id)).toEqual([pending, live]);
	});

	test("another player's contract is refused, public or not", async () => {
		for (const status of ["live", "pending", "cancelled"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after another
			const theirs = await contract(other, status);
			const res = await create(host, { contractIds: [theirs] });
			expect(res.status).toBe(403);
			expect(await errorCode(res)).toBe("FORBIDDEN");
		}
	});

	test("a contract that does not exist answers a player the same way", async () => {
		const missing = String(new mongoose.Types.ObjectId());
		const res = await create(host, { contractIds: [missing] });
		expect(res.status).toBe(403);
		expect((await create(mod, { contractIds: [missing] })).status).toBe(404);
	});

	test("a closed contract cannot be added, not even by staff", async () => {
		const closed = await contract(host, "ended");
		expect((await create(host, { contractIds: [closed] })).status).toBe(409);
		expect((await create(mod, { contractIds: [closed] })).status).toBe(409);
	});

	test("staff link any player's contract", async () => {
		const theirs = await contract(other);
		const id = await created(mod, { contractIds: [theirs] });
		expect(await linked(id)).toEqual([theirs]);
	});

	test("an event takes at most five", async () => {
		const ids = await Promise.all(
			Array.from({ length: 6 }, () => contract(host))
		);
		expect((await create(host, { contractIds: ids })).status).toBe(400);
	});
});

describe("editing", () => {
	test("the host adds and removes contracts, never someone else's", async () => {
		const first = await contract(host);
		const second = await contract(host);
		const theirs = await contract(other);
		const id = await created(host, { contractIds: [first] });

		const refused = await patch(host, id, { contractIds: [first, theirs] });
		expect(refused.status).toBe(403);
		expect(await linked(id)).toEqual([first]);

		const res = await patch(host, id, { contractIds: [second] });
		expect(res.status).toBe(200);
		expect(await linked(id)).toEqual([second]);
	});

	test("an edit without the field keeps the linked contracts", async () => {
		const mine = await contract(host);
		const id = await created(host, { contractIds: [mine] });
		expect((await patch(host, id, { title: "New name" })).status).toBe(200);
		expect(await linked(id)).toEqual([mine]);
	});

	test("the host keeps one that staff added or that closed since", async () => {
		const theirs = await contract(other);
		const mine = await contract(host);
		const id = await created(host, { contractIds: [mine] });
		await patch(admin, id, { contractIds: [mine, theirs] });
		await PlayerContractModel.updateOne({ _id: mine }, { status: "ended" });
		const res = await patch(host, id, { contractIds: [mine, theirs] });
		expect(res.status).toBe(200);
		expect(await linked(id)).toEqual([mine, theirs]);
	});

	test("another player cannot edit the event's contracts", async () => {
		const id = await created(host, {});
		const theirs = await contract(other);
		const res = await patch(other, id, { contractIds: [theirs] });
		expect(res.status).toBe(403);
		expect(await linked(id)).toEqual([]);
	});

	test("every date of a series links the contracts", async () => {
		const mine = await contract(admin);
		const series = {
			repeatEnd: at(15 * 24 * HOUR),
			repeatInterval: "week",
		};
		const id = await created(admin, { ...series, contractIds: [mine] });
		const children = () => EventModel.find({ parentId: id }).lean();
		const ids = async () =>
			(await children()).map((e) => (e.contractIds ?? []).map(String));
		expect(await ids()).toEqual([[mine], [mine]]);
		await patch(admin, id, { ...series, contractIds: [] });
		expect(await ids()).toEqual([[], []]);
	});
});

describe("who sees a linked contract", () => {
	test("one that waits for review shows to its author and staff only", async () => {
		const live = await contract(other);
		const pending = await contract(other, "pending");
		const id = await created(mod, { contractIds: [pending, live] });
		expect(await shown(id, null)).toEqual([live]);
		expect(await shown(id, host)).toEqual([live]);
		expect(await shown(id, other)).toEqual([pending, live]);
		expect(await shown(id, mod)).toEqual([pending, live]);
	});

	test("a cancelled one is off the event page, and the author can remove it", async () => {
		const mine = await contract(host, "live", "Medic Duty");
		const id = await created(host, { contractIds: [mine] });
		await EventModel.updateOne({ _id: id }, { pending: false });
		await PlayerContractModel.updateOne({ _id: mine }, { status: "cancelled" });
		expect(await shown(id, null)).toEqual([]);
		expect(await shown(id, host)).toEqual([]);
		const res = await call("GET", `/api/events/${id}/edit`, host);
		const form = (await res.json()) as EventForEdit;
		expect(form.contractIds).toEqual([mine]);
		expect(form.contracts.map((c) => [c.name, c.status])).toEqual([
			["Medic Duty", "cancelled"],
		]);
	});

	test("the edit form gives a host no details of another player's pending one", async () => {
		const pending = await contract(other, "pending");
		const id = await created(host, {});
		await patch(admin, id, { contractIds: [pending] });
		const res = await call("GET", `/api/events/${id}/edit`, host);
		const form = (await res.json()) as EventForEdit;
		expect(form.contractIds).toEqual([pending]);
		expect(form.contracts).toEqual([]);
	});
});

describe("contracts to copy from past events", () => {
	const past = async (user: TestUser) => {
		const res = await call("GET", "/api/events/mine/contracts", user);
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as PastEventContractsResult;
		return items.map((e) => [e.title, e.contracts.map((c) => c.id)]);
	};
	/** An event of `user` that started `hours` ago. */
	const held = (user: TestUser, hours: number, over: Record<string, unknown>) =>
		created(user, {
			endAt: at((1 - hours) * HOUR),
			startAt: at(-hours * HOUR),
			...over,
		});

	test("lists the player's own past events, the latest first", async () => {
		const user = await makeUser();
		const first = await contract(user);
		const second = await contract(user, "pending");
		await held(user, 48, { contractIds: [first], title: "Older" });
		await held(user, 24, { contractIds: [second, first], title: "Newer" });
		await held(user, 12, { title: "No contracts" });
		await created(user, { contractIds: [first], title: "Upcoming" });
		const gone = await held(user, 6, { contractIds: [first], title: "Gone" });
		await EventModel.updateOne({ _id: gone }, { deleted: true });
		expect(await past(user)).toEqual([
			["Newer", [second, first]],
			["Older", [first]],
		]);
		expect(await past(await makeUser())).toEqual([]);
	});

	test("shows own closed contracts, never another player's hidden one", async () => {
		const user = await makeUser();
		const mine = await contract(user);
		const live = await contract(other);
		const pending = await contract(other, "pending");
		const both = await held(user, 24, { contractIds: [mine], title: "Mixed" });
		const hidden = await held(user, 48, { title: "Hidden" });
		await EventModel.updateOne(
			{ _id: both },
			{ contractIds: [mine, live, pending] }
		);
		await EventModel.updateOne({ _id: hidden }, { contractIds: [pending] });
		await PlayerContractModel.updateOne({ _id: mine }, { status: "cancelled" });
		expect(await past(user)).toEqual([["Mixed", [mine, live]]]);
	});

	test("needs a signed-in player", async () => {
		const res = await call("GET", "/api/events/mine/contracts", null);
		expect(res.status).toBe(401);
	});
});
