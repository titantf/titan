// HTTP tests of event moderation for the staff console: a staff reject needs
// a reason and is audited, a host deletes their own event without one, staff
// act only on hosts below their own role, and approve / restore write one
// specific staff log row each.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { StaffEventList } from "@hype/contracts/staff-events-news";
import type { TestUser } from "../../testing/staff-events-news-harness";
import {
	call,
	db,
	errorCode,
	makeUser,
	staffLogs,
	tearDown,
} from "../../testing/staff-events-news-harness";

const { EventModel, mongoose, NotificationModel, ServerLogModel } = db;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(Date.now() + ms);

/** An event straight in the database; public and upcoming unless told otherwise. */
async function event(over: Record<string, unknown> = {}): Promise<string> {
	const doc = await EventModel.create({
		endAt: at(3 * HOUR),
		pending: false,
		startAt: at(2 * HOUR),
		title: "Event",
		...over,
	});
	return String(doc._id);
}

/** A pending weekly series of three dates hosted by `host`; returns the root id. */
async function pendingSeries(host: TestUser, title: string): Promise<string> {
	const rootId = await event({
		hostId: host.id,
		pending: true,
		repeatInterval: "week",
		title,
	});
	await EventModel.insertMany(
		[7, 14].map((d) => ({
			endAt: at(d * DAY + HOUR),
			hostId: host.id,
			parentId: rootId,
			pending: true,
			repeatInterval: "week",
			startAt: at(d * DAY),
			title,
		}))
	);
	return rootId;
}

const act = (
	action: "approve" | "delete" | "restore",
	id: string,
	user: TestUser,
	body?: unknown
) => call("POST", `/api/events/${id}/${action}`, user, body);

const stored = (id: string) => EventModel.findById(id).lean();

const listed = async (user: TestUser, status: string) => {
	const res = await call("GET", `/api/events/admin?status=${status}`, user);
	return ((await res.json()) as StaffEventList).items;
};

let player: TestUser;
let mod: TestUser;
let admin: TestUser;
let root: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	player = await makeUser();
	mod = await makeUser("mod");
	admin = await makeUser("admin");
	root = await makeUser("root");
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		EventModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

afterAll(tearDown, 60_000);

describe("reject and remove (POST /api/events/:id/delete)", () => {
	test("staff must give a reason; the reject is audited and the host is told", async () => {
		const id = await event({
			hostId: player.id,
			pending: true,
			title: "Shady giveaway",
		});
		for (const body of [{}, { reason: "" }, { reason: " ab " }]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await act("delete", id, mod, body);
			expect(res.status).toBe(400);
			expect(await errorCode(res)).toBe("REASON_REQUIRED");
		}
		expect((await stored(id))?.deleted).toBe(false);
		expect(await staffLogs()).toHaveLength(0);

		const res = await act("delete", id, mod, { reason: "Not a real event" });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ updated: 1 });
		const after = await stored(id);
		expect(after).toMatchObject({ deleted: true, remarks: "Not a real event" });
		expect(String(after?.reviewedBy)).toBe(mod.id);

		const rows = await staffLogs();
		expect(rows).toHaveLength(1);
		expect(String(rows[0]?.actorId)).toBe(mod.id);
		expect(rows[0]?.message).toContain(
			`rejected event "Shady giveaway" (${id}) (pending -> removed) reason: Not a real event`
		);
		expect(rows[0]?.message).toContain(mod.name);

		const notes = await NotificationModel.find({
			recipientId: player.id,
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.message).toContain("(Reason: Not a real event)");

		// The list shows the reason and who reviewed it.
		const [row] = await listed(mod, "deleted");
		expect(row).toMatchObject({
			canRemove: false,
			id,
			remarks: "Not a real event",
			reviewedBy: { id: mod.id, name: mod.name },
			state: "removed",
		});
		expect(row?.reviewedAt).toBeTruthy();
	});

	test("removing a public event is logged as removed, not rejected", async () => {
		const id = await event({ hostId: player.id, title: "Old meetup" });
		const res = await act("delete", id, mod, {
			reason: "Cancelled by the venue",
		});
		expect(res.status).toBe(200);
		expect((await staffLogs())[0]?.message).toContain(
			`removed event "Old meetup" (${id}) (public -> removed) reason: Cancelled by the venue`
		);
	});

	test("a host deletes their own event without a reason and without an audit row", async () => {
		const id = await event({ hostId: player.id, title: "Mine" });
		expect((await act("delete", id, player, {})).status).toBe(200);
		const after = await stored(id);
		expect(after?.deleted).toBe(true);
		expect(after?.reviewedBy ?? null).toBeNull();
		expect(await staffLogs()).toHaveLength(0);
		expect(await NotificationModel.countDocuments({})).toBe(0);

		// A moderator who hosts an event is its host first.
		const own = await event({ hostId: mod.id, title: "Mod night" });
		expect((await act("delete", own, mod, {})).status).toBe(200);
		expect(await staffLogs()).toHaveLength(0);
	});

	test("a player cannot delete someone else's event", async () => {
		const other = await makeUser();
		const id = await event({ hostId: other.id });
		const res = await act("delete", id, player, { reason: "I do not like it" });
		expect(res.status).toBe(403);
		expect((await stored(id))?.deleted).toBe(false);
	});

	test("staff remove only events of hosts below their own role; the owner role any", async () => {
		const otherMod = await makeUser("mod");
		const otherAdmin = await makeUser("admin");
		const byMod = await event({ hostId: otherMod.id, title: "By a mod" });
		const byAdmin = await event({ hostId: admin.id, title: "By an admin" });
		const reason = { reason: "Wrong date" };

		expect((await act("delete", byMod, mod, reason)).status).toBe(403);
		expect((await act("delete", byAdmin, mod, reason)).status).toBe(403);
		expect((await act("delete", byAdmin, otherAdmin, reason)).status).toBe(403);
		expect((await stored(byMod))?.deleted).toBe(false);
		expect((await stored(byAdmin))?.deleted).toBe(false);
		expect(await staffLogs()).toHaveLength(0);
		// The list tells the console not to offer what would be refused.
		const rows = await listed(mod, "upcoming");
		expect(rows.map((r) => r.canRemove)).toEqual([false, false]);

		expect((await act("delete", byMod, admin, reason)).status).toBe(200);
		expect((await act("delete", byAdmin, root, reason)).status).toBe(200);
		expect(await staffLogs()).toHaveLength(2);
	});

	test("rejecting a series with all = true removes every date and says how many", async () => {
		const rootId = await pendingSeries(player, "Weekly");
		const res = await act("delete", rootId, mod, {
			all: true,
			reason: "Duplicate series",
		});
		expect(await res.json()).toEqual({ updated: 3 });
		expect(await EventModel.countDocuments({ deleted: true })).toBe(3);
		expect((await staffLogs())[0]?.message).toContain(
			"(pending -> removed; 3 dates) reason: Duplicate series"
		);
	});
});

describe("approve and restore", () => {
	test("approve: role gate, every date of the series, one specific audit row", async () => {
		const rootId = await pendingSeries(player, "Weekly quiz");
		expect((await act("approve", rootId, player)).status).toBe(403);
		const res = await act("approve", rootId, mod);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ updated: 3 });
		expect(await EventModel.countDocuments({ pending: true })).toBe(0);
		const rows = await staffLogs();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.message).toContain(
			`approved event "Weekly quiz" (${rootId}) (pending -> public; 3 dates)`
		);
		expect(String((await stored(rootId))?.reviewedBy)).toBe(mod.id);
		expect(
			await NotificationModel.countDocuments({
				recipientId: player.id,
				type: "event.approved",
			})
		).toBe(1);
	});

	test("restore: role gate, clears the reason, one specific audit row", async () => {
		const id = await event({
			deleted: true,
			hostId: player.id,
			remarks: "spam",
			title: "Back again",
		});
		expect((await act("restore", id, player, {})).status).toBe(403);
		const res = await act("restore", id, mod, {});
		expect(res.status).toBe(200);
		expect(await stored(id)).toMatchObject({
			deleted: false,
			pending: false,
			remarks: "",
		});
		const rows = await staffLogs();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.message).toContain(
			`restored event "Back again" (${id}) (removed -> public)`
		);
	});
});
