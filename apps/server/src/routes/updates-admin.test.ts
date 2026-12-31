// Updates for staff (/api/updates/admin, #1962): role gate, the list with its
// counts and search, one form for every place, and the staff log row of every
// change.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/updates-admin.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	StaffUpdateList,
	StaffUpdateRow,
} from "@hype/contracts/staff-updates";
import type { UpdateSourceKind } from "@hype/contracts/updates-limits";
import type { Hono as HonoType } from "hono";

import type { AppEnv } from "../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel, ServerLogModel, UpdateEntryModel } =
	await import("@hype/db");
const { Hono } = await import("hono");
const { onError } = await import("../lib/http");
const { updatesAdminRoutes } = await import("./updates-admin");
const { activeNews } = await import("../services/updates/in-game");
const { getUpdate, listUpdates } = await import("../services/updates/queries");

const USER_ID = new mongoose.Types.ObjectId();
const STEAM_ID = "76561198000004323";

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
	app.route("/admin", updatesAdminRoutes);
	app.onError(onError);
	return app;
}
const mod = buildApp("mod");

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
	summary: "Double XP all weekend.",
	title: "Double XP",
	...over,
});

const row = async (res: Response, status = 200): Promise<StaffUpdateRow> => {
	expect(res.status).toBe(status);
	return (await res.json()) as StaffUpdateRow;
};
const create = async (over: Record<string, unknown> = {}) =>
	row(await send(mod, "POST", "", input(over)), 201);
const list = async (query = "") => {
	const res = await send(mod, "GET", query);
	expect(res.status).toBe(200);
	return (await res.json()) as StaffUpdateList;
};
const logs = async () =>
	(await ServerLogModel.find({}).sort({ _id: 1 }).lean()).map(
		({ message }) => message ?? ""
	);
const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

/** A row another place wrote. */
const imported = (kind: UpdateSourceKind, more: Record<string, unknown> = {}) =>
	UpdateEntryModel.create({
		date: at(-48 * HOUR),
		slug: `from-${kind}`,
		source: { id: kind, kind, url: "/updates" },
		summary: `From ${kind}`,
		title: `From ${kind}`,
		type: "patch",
		...more,
	});

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase(mongoose.connection, [UpdateEntryModel]);
	await ProfileModel.create({
		name: "Nia",
		steamId: STEAM_ID,
		userId: USER_ID,
	});
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		UpdateEntryModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a player is refused on every route; a moderator passes", async () => {
	const id = String(new mongoose.Types.ObjectId());
	const routes: [string, string, unknown?][] = [
		["GET", ""],
		["POST", "", input()],
		["PUT", `/${id}`, input()],
		["POST", `/${id}/end`, {}],
		["POST", `/${id}/hide`, {}],
		["DELETE", `/${id}`],
	];
	const player = buildApp("user");
	for (const [method, path, body] of routes) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
		const res = await send(player, method, path, body);
		expect({ path, status: res.status }).toEqual({ path, status: 403 });
	}
	expect(await UpdateEntryModel.countDocuments({})).toBe(0);
	for (const [method, path, body] of routes) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
		const res = await send(mod, method, path, body);
		expect([401, 403]).not.toContain(res.status);
	}
});

describe("the list", () => {
	test("newest first with counts per status; what others own is left out", async () => {
		await imported("in-game");
		await imported("steam");
		await imported("hype-blog", { type: "blog" });
		const live = await create({ gameUntil: at(HOUR).toISOString() });
		const later = await create({ date: at(HOUR).toISOString(), title: "Soon" });
		const draft = await create({ hidden: true, title: "Draft" });

		const all = await list();
		expect(all.counts).toEqual({ all: 4, game: 1, hidden: 1, scheduled: 1 });
		expect(all.items[0]).toMatchObject({ id: later.id, state: "scheduled" });
		expect(all.items.at(-1)?.title).toBe("From in-game");
		for (const [status, id] of [
			["game", live.id],
			["scheduled", later.id],
			["hidden", draft.id],
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const page = await list(`?status=${status}`);
			expect(page.items.map((item) => item.id)).toEqual([id ?? ""]);
			expect(page.total).toBe(1);
		}
		expect((await send(mod, "GET", "?status=nope")).status).toBe(400);
	});

	test("the search reads title, summary and text, as written", async () => {
		await create({ title: "Winter (sale) [50%]" });
		await create({ body: "The WINTER map is back.", title: "Map" });
		await create({ title: "Other" });
		expect((await list("?q=winter")).counts.all).toBe(2);
		expect((await list(`?q=${encodeURIComponent("(sale) [50%]")}`)).total).toBe(
			1
		);
		expect((await list(`?q=${encodeURIComponent(".*")}`)).total).toBe(0);
	});
});

describe("one form for every place", () => {
	test("one post shows in the list on the site and in game", async () => {
		const until = at(24 * HOUR).toISOString();
		const made = await create({ gameUntil: until, type: "new" });
		expect(made).toMatchObject({
			createdBy: { id: String(USER_ID), name: "Nia" },
			discord: false,
			gameUntil: until,
			launcher: true,
			site: true,
			source: "titan",
			state: "live",
			type: "new",
		});
		const page = await listUpdates({ page: 1, sort: "newest" });
		expect(page.items.map((item) => item.href)).toEqual([made.href]);
		const [shown] = await activeNews();
		expect(shown).toMatchObject({
			body: "Double XP all weekend.",
			title: "Double XP",
		});
		expect(shown?.link).toEndWith(made.href);
		const [message] = await logs();
		expect(message).toContain(`created update "Double XP" (${made.id}) (`);
		expect(message).toContain(`site, launcher, in game until ${until}`);
	});

	test("a scheduled one shows in game when it goes out, not before", async () => {
		await create({
			date: at(HOUR).toISOString(),
			gameUntil: at(5 * HOUR).toISOString(),
		});
		expect(await activeNews()).toEqual([]);
		expect((await listUpdates({ page: 1, sort: "newest" })).total).toBe(0);
		expect(await activeNews(at(2 * HOUR))).toHaveLength(1);
	});

	test("bad input is refused and writes nothing", async () => {
		const bad = [
			input({ title: "  " }),
			input({ summary: "" }),
			input({ summary: "x".repeat(201) }),
			input({ link: "javascript:alert(1)" }),
			input({ cover: "//evil.example/x.png" }),
			input({ gameUntil: at(-HOUR).toISOString() }),
			input({ date: "tomorrow" }),
			input({ type: "patch" }),
		];
		for (const body of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			expect((await send(mod, "POST", "", body)).status).toBe(400);
		}
		expect(await UpdateEntryModel.countDocuments({})).toBe(0);
		expect(await logs()).toEqual([]);
	});

	test("an edit keeps the date and the address, and the log says what changed", async () => {
		const made = await create({ gameUntil: at(24 * HOUR).toISOString() });
		const before = await UpdateEntryModel.findById(made.id).lean();
		await UpdateEntryModel.updateOne(
			{ _id: made.id },
			{ $set: { "game.toldAt": new Date() } }
		);
		const edited = await row(
			await send(
				mod,
				"PUT",
				`/${made.id}`,
				input({ gameUntil: made.gameUntil, title: "Triple XP" })
			)
		);
		expect(edited).toMatchObject({
			date: made.date,
			href: made.href,
			title: "Triple XP",
			type: "update",
		});
		const after = await UpdateEntryModel.findById(made.id).lean();
		expect(after?.game?.startsAt).toEqual(before?.game?.startsAt);
		// Told once: an edit never makes the chat say it again.
		expect(after?.game?.toldAt).toBeInstanceOf(Date);
		expect((await logs()).at(-1)).toContain(
			`edited update "Double XP" (${made.id}) (title: "Double XP" -> "Triple XP")`
		);
		const missing = String(new mongoose.Types.ObjectId());
		expect((await send(mod, "PUT", `/${missing}`, input())).status).toBe(404);
	});

	test("an old post keeps its label when the form leaves it out", async () => {
		const old = await imported("hype-patches");
		const edited = await row(
			await send(mod, "PUT", `/${old._id}`, input({ title: "Patch 1" }))
		);
		expect(edited).toMatchObject({ title: "Patch 1", type: "patch" });
		expect(edited.date).toBe(old.date.toISOString());
	});
});

test("the game command an old post holds is no link, and an edit keeps it", async () => {
	const old = await imported("in-game", { link: "sm_hop" });
	const id = String(old._id);
	const stored = async () => (await UpdateEntryModel.findById(id).lean())?.link;

	expect((await getUpdate(old.slug))?.link).toBeNull();
	expect((await list()).items[0]?.link).toBe("");

	const until = at(HOUR).toISOString();
	const put = (over: Record<string, unknown>) =>
		send(mod, "PUT", `/${id}`, input(over));
	await row(await put({ gameUntil: until }));
	expect(await stored()).toBe("sm_hop");
	expect((await activeNews())[0]?.link).toEndWith(`/updates/${old.slug}`);

	await row(await put({ link: "https://example.com/hop" }));
	expect(await stored()).toBe("https://example.com/hop");
	await row(await put({}));
	expect(await stored()).toBeNull();
});

describe("two staff on one update", () => {
	const edit = (id: string, over: Record<string, unknown>) =>
		send(mod, "PUT", `/${id}`, input(over));
	const refused = async (id: string, version: string | null) => {
		const res = await edit(id, { title: "Mine", version });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("UPDATE_CHANGED");
	};

	test("an edit from an older version is refused and changes nothing", async () => {
		const made = await create();
		expect(made.version).toBeNull();
		const theirs = await row(
			await edit(made.id, { title: "Theirs", version: made.version })
		);
		expect(theirs.version).not.toBeNull();
		await refused(made.id, made.version);
		expect((await list()).items[0]).toEqual(theirs);
		expect(await logs()).toHaveLength(2);
		// The form that has their text saves, and so does one without a version.
		await row(await edit(made.id, { version: theirs.version }));
		await refused(made.id, theirs.version);
		await row(await edit(made.id, { title: "No version" }));
	});

	test("hidden or out of the game counts as a newer version", async () => {
		const made = await create({ gameUntil: at(HOUR).toISOString() });
		const ended = await row(await send(mod, "POST", `/${made.id}/end`, {}));
		await refused(made.id, made.version);
		expect(await activeNews()).toEqual([]);
		await row(await edit(made.id, { version: ended.version }));

		const other = await create({ title: "Other" });
		const hidden = await row(await send(mod, "POST", `/${other.id}/hide`, {}));
		await refused(other.id, other.version);
		expect((await list("?status=hidden")).total).toBe(1);
		await row(await edit(other.id, { version: hidden.version }));
	});

	test("what a job writes is no newer version", async () => {
		const old = await imported("hype-patches");
		const id = String(old._id);
		await UpdateEntryModel.updateOne(
			{ _id: id },
			{ $set: { discordAt: new Date() } }
		);
		const saved = await row(await edit(id, { version: null }));
		expect(saved.title).toBe("Double XP");
	});
});

describe("take it down", () => {
	test("out of the game now; it stays on the site; a second time is 409", async () => {
		const made = await create({ gameUntil: at(24 * HOUR).toISOString() });
		const ended = await row(await send(mod, "POST", `/${made.id}/end`, {}));
		expect(ended).toMatchObject({ gameUntil: null, state: "live" });
		expect(await activeNews()).toEqual([]);
		expect((await listUpdates({ page: 1, sort: "newest" })).total).toBe(1);
		expect((await logs()).at(-1)).toContain(
			`took update "Double XP" (${made.id}) out of the game (until ${made.gameUntil} -> `
		);
		const again = await send(mod, "POST", `/${made.id}/end`, {});
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("UPDATE_NOT_IN_GAME");
	});

	test("hidden is gone everywhere, and the form puts it back", async () => {
		const made = await create({ gameUntil: at(24 * HOUR).toISOString() });
		const hidden = await row(await send(mod, "POST", `/${made.id}/hide`, {}));
		expect(hidden.state).toBe("hidden");
		expect(await activeNews()).toEqual([]);
		expect((await listUpdates({ page: 1, sort: "newest" })).total).toBe(0);
		const back = await row(await send(mod, "PUT", `/${made.id}`, input()));
		expect(back.state).toBe("live");
		expect((await listUpdates({ page: 1, sort: "newest" })).total).toBe(1);
	});

	test("only one written here can be deleted; an old post is hidden instead", async () => {
		const made = await create();
		expect((await send(mod, "DELETE", `/${made.id}`)).status).toBe(200);
		expect((await send(mod, "DELETE", `/${made.id}`)).status).toBe(404);
		expect((await logs()).at(-1)).toContain(
			`deleted update "Double XP" (${made.id})`
		);
		const old = await imported("in-game");
		const refused = await send(mod, "DELETE", `/${old._id}`);
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("CONFLICT");
		expect(await UpdateEntryModel.countDocuments({})).toBe(1);
	});
});
