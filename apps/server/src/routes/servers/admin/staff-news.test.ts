// In-game news for the staff console (/api/servers/admin/news*): role gate,
// the state filter with its counts, validation, End now, and the specific
// staff log row of every change.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	StaffNewsList,
	StaffNewsRow,
} from "@hype/contracts/staff-events-news";
import type { Hono as HonoType } from "hono";

import type { AppEnv } from "../../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

const DB_URL = process.env.TEST_DATABASE_URL_SERVERS_NEWS ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel, ServerLogModel, ServerNewsModel } =
	await import("@hype/db");
const { Hono } = await import("hono");
const { onError } = await import("../../../lib/http");
const { adminRoutes } = await import("../admin");

const USER_ID = new mongoose.Types.ObjectId();
const STEAM_ID = "76561198000004322";

function buildApp(role: string): HonoType<AppEnv> {
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		c.set("user", {
			id: String(USER_ID),
			name: "Nia",
			role,
		} as unknown as NonNullable<AppEnv["Variables"]["user"]>);
		c.set("profile", {
			_id: new mongoose.Types.ObjectId(),
			name: "Nia",
			steamId: STEAM_ID,
			userId: USER_ID,
		} as unknown as NonNullable<AppEnv["Variables"]["profile"]>);
		await next();
	});
	app.route("/admin", adminRoutes);
	app.onError(onError);
	return app;
}

const send = (
	app: HonoType<AppEnv>,
	method: string,
	path: string,
	body?: unknown
) =>
	app.request(`/admin${path}`, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			"idempotency-key": crypto.randomUUID(),
		},
		method,
	});

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms);
const input = (over: Record<string, unknown> = {}) => ({
	body: "Double XP all weekend.\nSee you on the servers!",
	endsAt: at(24 * HOUR).toISOString(),
	link: "https://titan.tf/blog/1",
	startsAt: at(-HOUR).toISOString(),
	title: "Double XP",
	...over,
});

const logs = () => ServerLogModel.find({}).sort({ _id: 1 }).lean();
const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

const mod = buildApp("mod");

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await ProfileModel.create({
		name: "Nia",
		steamId: STEAM_ID,
		userId: USER_ID,
	});
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		ServerNewsModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("in-game news: role gate", () => {
	test("a player is refused on every route; a moderator passes", async () => {
		const id = String(new mongoose.Types.ObjectId());
		const routes: [string, string, unknown?][] = [
			["GET", "/news"],
			["POST", "/news", input()],
			["PATCH", `/news/${id}`, input()],
			["POST", `/news/${id}/end`, {}],
			["DELETE", `/news/${id}`],
		];
		const player = buildApp("user");
		for (const [method, path, body] of routes) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(player, method, path, body);
			expect({ path, status: res.status }).toEqual({ path, status: 403 });
		}
		expect(await ServerNewsModel.countDocuments({})).toBe(0);
		for (const [method, path, body] of routes) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(mod, method, path, body);
			expect([401, 403]).not.toContain(res.status);
		}
	});
});

describe("GET /news", () => {
	test("state filter, counts per state and page shape", async () => {
		const [live, scheduled, ended] = await ServerNewsModel.create([
			{ endsAt: at(HOUR), startsAt: at(-HOUR), title: "Live now" },
			{ endsAt: at(48 * HOUR), startsAt: at(24 * HOUR), title: "Next week" },
			{ endsAt: at(-HOUR), startsAt: at(-48 * HOUR), title: "Last week" },
		]);
		const get = async (query = "") => {
			const res = await send(mod, "GET", `/news${query}`);
			expect(res.status).toBe(200);
			return (await res.json()) as StaffNewsList;
		};
		const counts = { all: 3, ended: 1, live: 1, scheduled: 1 };

		const all = await get();
		expect(all).toMatchObject({
			counts,
			limit: 20,
			page: 1,
			pages: 1,
			total: 3,
		});
		// Newest start first.
		expect(all.items.map((i) => [i.id, i.state])).toEqual([
			[String(scheduled?._id), "scheduled"],
			[String(live?._id), "live"],
			[String(ended?._id), "ended"],
		]);
		expect(all.items[0]).not.toHaveProperty("_id");
		// Imported rows have no creator.
		expect(all.items[0]?.createdBy).toBeNull();

		for (const [status, doc] of [
			["live", live],
			["scheduled", scheduled],
			["ended", ended],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const page = await get(`?status=${status}`);
			expect(page.counts).toEqual(counts);
			expect(page.total).toBe(1);
			expect(page.items.map((i) => [i.id, i.state])).toEqual([
				[String(doc?._id), status],
			]);
		}
		expect((await send(mod, "GET", "/news?status=nope")).status).toBe(400);

		const paged = await get("?limit=2&page=2");
		expect(paged).toMatchObject({ limit: 2, page: 2, pages: 2, total: 3 });
		expect(paged.items).toHaveLength(1);
	});
});

describe("GET /news: search and sort", () => {
	const titles = async (query: string) => {
		const res = await send(mod, "GET", `/news${query}`);
		expect(res.status).toBe(200);
		const page = (await res.json()) as StaffNewsList;
		return { ...page, titles: page.items.map((i) => i.title) };
	};

	test("q searches the title and the message; the counts follow", async () => {
		await ServerNewsModel.create([
			{
				body: "All weekend",
				endsAt: at(5 * HOUR),
				startsAt: at(-HOUR),
				title: "Double XP",
			},
			{
				body: "Vote for double the fun",
				endsAt: at(2 * HOUR),
				startsAt: at(-3 * HOUR),
				title: "Map vote",
			},
			{
				endsAt: at(48 * HOUR),
				startsAt: at(24 * HOUR),
				title: "Winter (sale) [50%]",
			},
		]);
		const found = await titles("?q=DOUBLE");
		expect([...found.titles].sort()).toEqual(["Double XP", "Map vote"]);
		expect(found.counts).toEqual({ all: 2, ended: 0, live: 2, scheduled: 0 });
		expect(found.total).toBe(2);
		const literal = await titles(`?q=${encodeURIComponent("(sale) [50%]")}`);
		expect(literal.titles).toEqual(["Winter (sale) [50%]"]);
		expect(literal.counts.scheduled).toBe(1);
		// A pattern is not a pattern here.
		expect((await titles(`?q=${encodeURIComponent(".*")}`)).total).toBe(0);
		expect((await titles("?status=scheduled&q=double")).titles).toEqual([]);
	});

	test("each state has its default order; sort overrides it", async () => {
		await ServerNewsModel.create([
			// Live: A started last, B ends first.
			{ endsAt: at(5 * HOUR), startsAt: at(-HOUR), title: "A" },
			{ endsAt: at(2 * HOUR), startsAt: at(-3 * HOUR), title: "B" },
			// Scheduled: C starts first.
			{ endsAt: at(48 * HOUR), startsAt: at(24 * HOUR), title: "C" },
			{ endsAt: at(96 * HOUR), startsAt: at(72 * HOUR), title: "D" },
		]);
		const live = await titles("?status=live");
		expect(live.sort).toBe("ending");
		expect(live.titles).toEqual(["B", "A"]);
		expect((await titles("?status=live&sort=newest")).titles).toEqual([
			"A",
			"B",
		]);
		const scheduled = await titles("?status=scheduled");
		expect(scheduled.sort).toBe("starting");
		expect(scheduled.titles).toEqual(["C", "D"]);
		const all = await titles("");
		expect(all.sort).toBe("newest");
		expect(all.titles).toEqual(["D", "C", "A", "B"]);
		expect((await titles("?sort=starting")).titles).toEqual([
			"B",
			"A",
			"C",
			"D",
		]);
		expect((await titles("?sort=ending")).titles).toEqual(["B", "A", "C", "D"]);
		expect((await titles("?status=ended")).sort).toBe("newest");
		expect((await send(mod, "GET", "/news?sort=random")).status).toBe(400);
	});
});

describe("create, edit, end and delete", () => {
	test("create: 201 row with its creator, and a specific audit row", async () => {
		const res = await send(mod, "POST", "/news", input());
		expect(res.status).toBe(201);
		const row = (await res.json()) as StaffNewsRow;
		expect(row).toMatchObject({
			body: "Double XP all weekend.\nSee you on the servers!",
			createdBy: { id: String(USER_ID), name: "Nia" },
			link: "https://titan.tf/blog/1",
			state: "live",
			title: "Double XP",
		});
		expect(row).not.toHaveProperty("_id");
		const rows = await logs();
		expect(rows).toHaveLength(1);
		expect(String(rows[0]?.actorId)).toBe(String(USER_ID));
		expect(rows[0]?.message).toContain(
			`created in-game news "Double XP" (${row.id}) (runs `
		);
	});

	test("validation: title, message length, link and dates", async () => {
		const bad = [
			input({ title: "  " }),
			input({ body: "x".repeat(257) }),
			input({ link: "javascript:alert(1)" }),
			input({ endsAt: at(-2 * HOUR).toISOString() }),
			input({ startsAt: "tomorrow" }),
		];
		for (const body of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await send(mod, "POST", "/news", body);
			expect(res.status).toBe(400);
		}
		expect(await ServerNewsModel.countDocuments({})).toBe(0);
		expect(await logs()).toHaveLength(0);
	});

	test("edit: the audit row says what changed; unknown id is 404", async () => {
		const created = (await (
			await send(mod, "POST", "/news", input())
		).json()) as StaffNewsRow;
		await ServerLogModel.deleteMany({});
		const res = await send(
			mod,
			"PATCH",
			`/news/${created.id}`,
			input({
				endsAt: created.endsAt,
				startsAt: created.startsAt,
				title: "Triple XP",
			})
		);
		expect(res.status).toBe(200);
		expect(((await res.json()) as StaffNewsRow).title).toBe("Triple XP");
		const rows = await logs();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.message).toContain(
			`edited in-game news "Double XP" (${created.id}) (title: "Double XP" -> "Triple XP")`
		);

		const missing = String(new mongoose.Types.ObjectId());
		expect((await send(mod, "PATCH", `/news/${missing}`, input())).status).toBe(
			404
		);
	});

	test("end now: only live news, sets endsAt to now, audited", async () => {
		const [live, scheduled] = await ServerNewsModel.create([
			{ endsAt: at(24 * HOUR), startsAt: at(-HOUR), title: "Live now" },
			{ endsAt: at(48 * HOUR), startsAt: at(24 * HOUR), title: "Later" },
		]);
		const res = await send(mod, "POST", `/news/${live?._id}/end`, {});
		expect(res.status).toBe(200);
		const row = (await res.json()) as StaffNewsRow;
		expect(row.state).toBe("ended");
		expect(Math.abs(new Date(row.endsAt).getTime() - Date.now())).toBeLessThan(
			60_000
		);
		const rows = await logs();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.message).toContain(
			`ended in-game news "Live now" (${live?._id}) (until `
		);

		// Not live: nothing to end.
		for (const id of [live?._id, scheduled?._id]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const again = await send(mod, "POST", `/news/${id}/end`, {});
			expect(again.status).toBe(409);
			expect(await errorCode(again)).toBe("NEWS_NOT_LIVE");
		}
		expect(await logs()).toHaveLength(1);
		const missing = String(new mongoose.Types.ObjectId());
		expect((await send(mod, "POST", `/news/${missing}/end`, {})).status).toBe(
			404
		);
	});

	test("delete: gone, audited with its state; a second delete is 404", async () => {
		const [doc] = await ServerNewsModel.create([
			{ endsAt: at(-HOUR), startsAt: at(-48 * HOUR), title: "Old news" },
		]);
		const res = await send(mod, "DELETE", `/news/${doc?._id}`);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
		expect(await ServerNewsModel.countDocuments({})).toBe(0);
		const rows = await logs();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.message).toContain(
			`deleted in-game news "Old news" (${doc?._id}) (ended, ran `
		);
		expect((await send(mod, "DELETE", `/news/${doc?._id}`)).status).toBe(404);
	});
});
