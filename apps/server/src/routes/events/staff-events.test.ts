// HTTP tests of the staff events list, GET /api/events/admin: role gate,
// statuses and their counts, the state of a row, title search, paging and
// what a row carries. Reject / approve / restore: staff-events-moderation.test.ts.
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
	makeUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const { EventModel, mongoose } = db;

const list = async (user: TestUser, query = "") => {
	const res = await call("GET", `/api/events/admin${query}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as StaffEventList;
};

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
	await EventModel.deleteMany({});
});

afterAll(tearDown, 60_000);

describe("GET /api/events/admin", () => {
	test("role gate: signed out 401, player 403, every staff role 200", async () => {
		expect((await call("GET", "/api/events/admin", null)).status).toBe(401);
		expect((await call("GET", "/api/events/admin", player)).status).toBe(403);
		for (const staff of [mod, admin, root]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("GET", "/api/events/admin", staff);
			expect(res.status).toBe(200);
		}
	});

	test("statuses, counts and the state of each row", async () => {
		const pending = await event({ pending: true, title: "Alpha" });
		const upcoming = await event({ title: "Beta" });
		const live = await event({
			endAt: at(HOUR),
			startAt: at(-HOUR),
			title: "Gamma",
		});
		const past = await event({
			endAt: at(-4 * HOUR),
			startAt: at(-5 * HOUR),
			title: "Delta",
		});
		const removed = await event({
			deleted: true,
			remarks: "spam",
			title: "Epsilon",
		});
		// A weekly series whose first date is over but two dates are ahead.
		const series = await event({
			endAt: at(-8 * DAY + HOUR),
			repeatEnd: at(14 * DAY),
			repeatInterval: "week",
			startAt: at(-8 * DAY),
			title: "Zeta",
		});
		await EventModel.insertMany(
			[-DAY, 6 * DAY, 13 * DAY].map((ms) => ({
				endAt: at(ms + HOUR),
				parentId: series,
				pending: false,
				repeatEnd: at(14 * DAY),
				repeatInterval: "week",
				startAt: at(ms),
				title: "Zeta",
			}))
		);

		const counts = { all: 6, deleted: 1, past: 1, pending: 1, upcoming: 3 };
		// The default status stays the review queue.
		const byDefault = await list(mod);
		expect(byDefault.counts).toEqual(counts);
		expect(byDefault.status).toBe("pending");
		expect(byDefault.items.map((i) => [i.id, i.state])).toEqual([
			[pending, "pending"],
		]);
		expect((await list(mod, "?status=pending")).items).toHaveLength(1);

		// Upcoming: soonest first; the series row stands for its next date.
		const ahead = await list(mod, "?status=upcoming");
		expect(ahead.total).toBe(3);
		expect(ahead.items.map((i) => [i.id, i.state])).toEqual([
			[series, "upcoming"],
			[live, "live"],
			[upcoming, "upcoming"],
		]);
		const [row] = ahead.items;
		expect(row?.series).toMatchObject({
			dates: 4,
			interval: "week",
			upcoming: 2,
		});
		const next = new Date(row?.series?.next?.startAt ?? 0).getTime();
		expect(Math.abs(next - (Date.now() + 6 * DAY))).toBeLessThan(60_000);
		expect(ahead.items[2]?.series).toBeNull();

		const over = await list(mod, "?status=past");
		expect(over.items.map((i) => [i.id, i.state])).toEqual([[past, "past"]]);

		const gone = await list(mod, "?status=deleted");
		expect(gone.items.map((i) => [i.id, i.state, i.remarks])).toEqual([
			[removed, "removed", "spam"],
		]);

		// All: roots only, never the dates of a series.
		const all = await list(mod, "?status=all");
		expect(all.total).toBe(6);
		expect(new Set(all.items.map((i) => i.id))).toEqual(
			new Set([pending, upcoming, live, past, removed, series])
		);

		// auto: the review queue while it has events, then what is coming up.
		expect((await list(mod, "?status=auto")).status).toBe("pending");
		await EventModel.deleteOne({ _id: pending });
		const auto = await list(mod, "?status=auto");
		expect(auto.status).toBe("upcoming");
		expect(auto.total).toBe(3);

		const bad = await call("GET", "/api/events/admin?status=nope", mod);
		expect(bad.status).toBe(400);
	});

	test("an all-day event is live on its day and upcoming until it ends", async () => {
		const start = at(-2 * HOUR);
		const id = await event({ endAt: start, startAt: start, title: "All day" });
		const page = await list(mod, "?status=upcoming");
		expect(page.items.map((i) => [i.id, i.state, i.allDay])).toEqual([
			[id, "live", true],
		]);
		expect(page.counts.past).toBe(0);
	});

	test("q searches the title: literal, case-insensitive, and the counts follow", async () => {
		await event({ pending: true, title: "Alpha raid" });
		await event({ title: "Beta RAID night" });
		await event({ title: "50% off (maybe) [x]" });
		await event({ deleted: true, title: "Quiet one" });

		const raid = await list(mod, "?status=all&q=raid");
		expect(raid.items.map((i) => i.title).sort()).toEqual([
			"Alpha raid",
			"Beta RAID night",
		]);
		expect(raid.counts).toEqual({
			all: 2,
			deleted: 0,
			past: 0,
			pending: 1,
			upcoming: 1,
		});
		const literal = await list(
			mod,
			`?status=all&q=${encodeURIComponent("(maybe) [x]")}`
		);
		expect(literal.items.map((i) => i.title)).toEqual(["50% off (maybe) [x]"]);
		// A pattern is not a pattern here.
		const pattern = await list(
			mod,
			`?status=all&q=${encodeURIComponent(".*")}`
		);
		expect(pattern.total).toBe(0);
		expect((await list(mod, "?status=all")).total).toBe(4);
	});

	test("a row carries the host, the RSVP counts and what the viewer may do", async () => {
		const id = await event({
			banner: "https://cdn.example/banner.png",
			hostId: player.id,
			hostSteamId: player.steamId,
			rsvpCounts: { maybe: 2, no: 1, yes: 5 },
			title: "Hosted",
		});
		const system = await event({ title: "By Titan" });
		const forMod = await list(mod, "?status=upcoming");
		const row = forMod.items.find((i) => i.id === id);
		expect(row).toMatchObject({
			banner: "https://cdn.example/banner.png",
			canEdit: false,
			canRemove: true,
			counts: { maybe: 2, no: 1, yes: 5 },
			deleted: false,
			host: { id: player.id, name: player.name, steamId: player.steamId },
			pending: false,
			remarks: "",
			reviewedAt: null,
			reviewedBy: null,
			state: "upcoming",
			title: "Hosted",
		});
		expect(row).not.toHaveProperty("_id");
		expect(forMod.items.find((i) => i.id === system)?.host).toBeNull();
		// Admins may open the editor of any event.
		const forAdmin = await list(admin, "?status=upcoming");
		expect(forAdmin.items.find((i) => i.id === id)?.canEdit).toBe(true);
	});

	test("sort orders with their defaults, series only and the host filter", async () => {
		const day = (d: number) => ({
			endAt: at(d * DAY + HOUR),
			startAt: at(d * DAY),
		});
		await event({
			...day(3),
			hostId: player.id,
			rsvpCounts: { yes: 4 },
			title: "A",
		});
		await event({
			...day(1),
			repeatInterval: "week",
			rsvpCounts: { yes: 1 },
			title: "B",
		});
		await event({ ...day(2), rsvpCounts: { yes: 9 }, title: "C" });
		const titles = async (query: string) =>
			(await list(mod, `?status=upcoming${query}`)).items.map((i) => i.title);

		const byDefault = await list(mod, "?status=upcoming");
		expect(byDefault.sort).toBe("soonest");
		expect(byDefault.host).toBeNull();
		expect(byDefault.items.map((i) => i.title)).toEqual(["B", "C", "A"]);
		expect(await titles("&sort=latest")).toEqual(["A", "C", "B"]);
		// Created in the order A, B, C.
		expect(await titles("&sort=newest")).toEqual(["C", "B", "A"]);
		expect(await titles("&sort=going")).toEqual(["C", "A", "B"]);
		// The default order of the other statuses.
		expect((await list(mod, "?status=pending")).sort).toBe("soonest");
		expect((await list(mod, "?status=past")).sort).toBe("latest");
		expect((await list(mod, "?status=all")).sort).toBe("latest");
		expect((await list(mod, "?status=deleted")).sort).toBe("newest");

		const series = await list(mod, "?status=upcoming&series=1");
		expect(series.items.map((i) => i.title)).toEqual(["B"]);
		expect(series.counts).toMatchObject({ all: 1, upcoming: 1 });

		const hosted = await list(mod, `?status=upcoming&host=${player.id}`);
		expect(hosted.items.map((i) => i.title)).toEqual(["A"]);
		expect(hosted.counts).toMatchObject({ all: 1, upcoming: 1 });
		expect(hosted.host).toMatchObject({ id: player.id, name: player.name });

		for (const query of ["?sort=random", "?host=nobody", "?series=yes"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("GET", `/api/events/admin${query}`, mod);
			expect({ query, status: res.status }).toEqual({ query, status: 400 });
		}
	});

	test("pages: limit and page", async () => {
		await Promise.all(
			[1, 2, 3].map((i) =>
				event({
					endAt: at(i * DAY + HOUR),
					startAt: at(i * DAY),
					title: `E${i}`,
				})
			)
		);
		const first = await list(mod, "?status=upcoming&limit=2");
		expect(first).toMatchObject({ limit: 2, page: 1, pages: 2, total: 3 });
		expect(first.items.map((i) => i.title)).toEqual(["E1", "E2"]);
		const second = await list(mod, "?status=upcoming&limit=2&page=2");
		expect(second.items.map((i) => i.title)).toEqual(["E3"]);
	});
});
