// GitHub releases come in by themselves (#1962): one entry a day, quiet, and
// staff have the last word. An AI writes them when there is one (#1999).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/github-releases.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const { mongoose, UpdateEntryModel, UpdateReleaseModel } = await import(
	"@hype/db"
);
const { readReleases, syncGithubReleases } = await import("./github-releases");
const { activeNews } = await import("./in-game");
const { listUpdates } = await import("./queries");
const { newUpdates } = await import("../whats-new/more-lists");

const NOW = new Date();
NOW.setUTCHours(18, 0, 0, 0);
const TODAY = NOW.toISOString().slice(0, 10);
const LINES = [
	"feat(shop): gift cards for your friends",
	"feat(pets): your pet waits at the door",
	"fix(mvm): the wave number is right again",
];

interface Row {
	body: string;
	draft: boolean;
	published_at: string | null;
	tag_name: string;
}
const release = (n: number, hour: number, lines: string[]): Row => ({
	body: lines.map((line) => `- ${line} (b1550e9c5)`).join("\n"),
	draft: false,
	published_at: `${TODAY}T${String(hour).padStart(2, "0")}:00:00Z`,
	tag_name: `plugins-v3.2.2.${n}`,
});
const answer =
	(rows: unknown, status = 200) =>
	() =>
		Promise.resolve(Response.json(rows, { status }));
/** Players have every release (./live-releases.test.ts has the others). */
const live = { servers: "9.0.0.0", siteHas: () => Promise.resolve(true) };
const sync = (rows: unknown, status = 200) =>
	syncGithubReleases({ fetch: answer(rows, status), live, now: NOW });
const entries = () => UpdateEntryModel.find({}).lean();

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase(mongoose.connection, [
		UpdateEntryModel,
		UpdateReleaseModel,
	]);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await UpdateEntryModel.collection.deleteMany({});
	await UpdateReleaseModel.collection.deleteMany({});
});

describe("GitHub releases", () => {
	test("a day is one entry: shown in game, told to nobody", async () => {
		const rows = [release(971, 9, LINES.slice(1)), release(970, 8, LINES)];
		expect(await sync(rows)).toMatchObject({ days: { [TODAY]: "created" } });
		const [entry, ...others] = await entries();
		expect(others).toEqual([]);
		expect(entry).toMatchObject({
			link: "https://github.com/titantf/titan/compare/plugins-v3.2.2.970...plugins-v3.2.2.971",
			source: { id: TODAY, kind: "github" },
			type: "new",
		});
		expect(entry?.title).toStartWith("Update of ");
		expect(entry?.body?.text).toContain("Shop: gift cards for your friends");
		// Told already, so the game chat stays quiet; no Discord post either.
		expect(entry?.game?.toldAt).toEqual(NOW);
		expect(entry?.shows?.discord).toBeFalsy();
		expect(entry?.discordAt).toBeUndefined();
		// From the game it opens the plain page, not the notes on GitHub.
		const [news] = await activeNews(NOW);
		expect(news?.link).toEndWith(`/updates/${entry?.slug}`);
	});

	test("it grows with the day and keeps its date and address", async () => {
		const first = release(970, 8, LINES);
		await sync([first]);
		const [before] = await entries();
		expect(await sync([first])).toMatchObject({ days: { [TODAY]: "same" } });
		const later = release(971, 12, ["feat(guilds): a banner for your guild"]);
		expect(await sync([later, first])).toMatchObject({
			days: { [TODAY]: "updated" },
		});
		const [after, ...others] = await entries();
		expect(others).toEqual([]);
		expect(after?.body?.text).toContain("Guilds: a banner for your guild");
		expect(after?.date).toEqual(before?.date);
		expect(after?.slug).toBe(before?.slug ?? "");
	});

	test("what staff edited or hid stays as they left it", async () => {
		await sync([release(970, 8, LINES)]);
		await UpdateEntryModel.updateOne(
			{},
			{ $set: { hidden: true, staffEditedAt: NOW, title: "Ours" } }
		);
		const more = release(971, 12, ["feat(guilds): a banner for your guild"]);
		expect(await sync([more, release(970, 8, LINES)])).toMatchObject({
			days: { [TODAY]: "staff" },
		});
		expect(await entries()).toMatchObject([{ hidden: true, title: "Ours" }]);
	});

	test("a day with little to say waits, and a failed read changes nothing", async () => {
		expect(await sync([release(970, 8, LINES.slice(0, 1))])).toMatchObject({
			days: { [TODAY]: "waiting" },
		});
		expect(await sync({ message: "rate limit" }, 403)).toEqual({
			reason: "GitHub answered 403",
		});
		expect(await entries()).toEqual([]);
	});

	test("drafts are left out and the next page is read when it is needed", async () => {
		const pages = [
			Array.from({ length: 100 }, (_, i) => release(200 + i, 9, [])),
			[
				release(100, 8, LINES),
				{ ...release(99, 8, LINES), draft: true, published_at: null },
			],
		];
		const asked: string[] = [];
		const found = await readReleases(new Date(`${TODAY}T00:00:00Z`), {
			fetch: (url) => {
				asked.push(url);
				return Promise.resolve(Response.json(pages[asked.length - 1]));
			},
		});
		expect(asked).toHaveLength(2);
		expect(found).toHaveLength(101);
	});

	test("players find it in the list", async () => {
		await sync([release(970, 0, LINES)]);
		await UpdateEntryModel.updateOne(
			{},
			{ $set: { date: new Date(Date.now() - 1000) } }
		);
		const page = await listUpdates({ page: 1, sort: "newest" });
		expect(page.items.map((item) => item.source.kind)).toEqual(["github"]);
	});
});

/** A day of the past that is always inside the window and after the first day. */
const LONG_AGO = new Date("2026-12-28T18:00:00Z");
const onDay = (day: string, n: number, lines = LINES): Row => ({
	...release(n, 9, lines),
	published_at: `${day}T09:00:00Z`,
});
const TITLE = "Gift cards for your friends";

/** An AI that writes one good text, and how often it was asked for one. */
function writer(change: Record<string, unknown> = {}) {
	const days: string[] = [];
	const ai = ({ session, user }: { session: string; user: string }) => {
		if (user.startsWith("id: title")) {
			return Promise.resolve(JSON.stringify({ wrong: [] }));
		}
		days.push(session.slice(-10));
		return Promise.resolve(
			JSON.stringify({
				groups: [
					{
						lines: [{ from: [1], text: "Send a gift card to a friend." }],
						name: "Shop",
					},
				],
				summary: "Send a gift card, and see your pet at the door.",
				title: TITLE,
				...change,
			})
		);
	};
	return { ai, days };
}
const down = () => Promise.reject(new Error("the AI answered 503"));
type Ai = ReturnType<typeof writer>["ai"];
const syncWith = (ai: Ai, rows: Row[], now = NOW) =>
	syncGithubReleases({ ai, fetch: answer(rows), live, now });

describe("GitHub releases written by an AI", () => {
	test("a day gets its title, summary and groups; a second run changes nothing", async () => {
		const { ai, days } = writer();
		const rows = [release(970, 8, LINES)];
		expect(await syncWith(ai, rows)).toMatchObject({
			days: { [TODAY]: "created" },
		});
		const first = await entries();
		expect(first).toMatchObject([
			{
				body: { text: "## Shop\n\n- Send a gift card to a friend." },
				summary: "Send a gift card, and see your pet at the door.",
				title: TITLE,
			},
		]);
		expect(await syncWith(ai, rows)).toMatchObject({
			days: { [TODAY]: "same" },
		});
		expect(await entries()).toEqual(first);
		expect(days).toEqual([TODAY]);
	});

	test("a plain entry is written again and keeps its date and address", async () => {
		const rows = [release(970, 8, LINES)];
		await sync(rows);
		const [before] = await entries();
		expect(await syncWith(writer().ai, rows)).toMatchObject({
			days: { [TODAY]: "updated" },
		});
		expect(await entries()).toMatchObject([
			{ date: before?.date, slug: before?.slug, title: TITLE },
		]);
	});

	test("while the AI is down or answers badly a day keeps its text", async () => {
		const first = [release(970, 8, LINES)];
		const more = [
			release(971, 12, ["feat(guilds): a banner for your guild"]),
			...first,
		];
		const bad = writer({ title: "An exploit is closed" }).ai;
		// Without an entry yet, the plain lines come first.
		expect(await syncWith(down, first)).toMatchObject({
			days: { [TODAY]: "created" },
		});
		expect((await entries())[0]?.title).toStartWith("Update of ");
		await syncWith(writer().ai, first);
		const written = await entries();
		const kept = { days: { [TODAY]: "kept" } };
		expect(await syncWith(down, more)).toMatchObject(kept);
		expect(await syncWith(bad, more)).toMatchObject(kept);
		// So does a server that lost its key.
		expect(await sync(more)).toMatchObject(kept);
		expect(await entries()).toEqual(written);
		// The next run that gets an answer writes it.
		expect(await syncWith(writer().ai, more)).toMatchObject({
			days: { [TODAY]: "updated" },
		});
	});

	test("a day that is over waits for the AI, and a stopped run changes nothing", async () => {
		const old = [onDay("2026-12-18", 972)];
		expect(await syncWith(down, old, LONG_AGO)).toMatchObject({
			days: { "2026-12-18": "waiting" },
		});
		// A release restarts the server while the AI writes.
		const stop = new AbortController();
		const stopped = () => {
			stop.abort();
			return Promise.reject(new Error("Server shutting down"));
		};
		const today = [release(970, 8, LINES)];
		expect(
			await syncGithubReleases({
				ai: stopped,
				fetch: answer(today),
				live,
				now: NOW,
				signal: stop.signal,
			})
		).toMatchObject({ days: { [TODAY]: "waiting" } });
		expect(await entries()).toEqual([]);
		await syncWith(writer().ai, old, LONG_AGO);
		expect(await entries()).toMatchObject([{ title: TITLE }]);
	});

	test("every day since the first one is written, quietly, once", async () => {
		const { ai, days } = writer();
		const rows = [
			onDay("2026-12-27", 980),
			onDay("2026-12-18", 972),
			onDay("2026-12-16", 971, LINES.slice(0, 1)),
			onDay("2026-12-15", 970),
			onDay("2026-12-14", 969),
		];
		await syncWith(ai, rows, LONG_AGO);
		const found = await UpdateEntryModel.find({}).sort({ date: 1 }).lean();
		expect(found.map((entry) => entry.date.toISOString().slice(0, 10))).toEqual(
			["2026-12-15", "2026-12-16", "2026-12-18", "2026-12-27"]
		);
		// Told already, not on Discord, and only yesterday's is new to players.
		for (const entry of found) {
			expect(entry.game?.toldAt).toEqual(entry.date);
			expect(entry.shows?.discord).toBeFalsy();
		}
		expect(found.map((entry) => Boolean(entry.movedAt))).toEqual([
			true,
			true,
			true,
			false,
		]);
		const unread = (await newUpdates()).items.map((item) => item.id);
		for (const entry of found.slice(0, 3)) {
			expect(unread).not.toContain(String(entry._id));
		}
		// The game lists the old days too.
		expect(await activeNews(LONG_AGO)).toHaveLength(4);
		expect(days).toHaveLength(4);
		await syncWith(ai, rows, LONG_AGO);
		expect(days).toHaveLength(4);
		expect(await UpdateEntryModel.find({}).sort({ date: 1 }).lean()).toEqual(
			found
		);
	});

	test("what staff edited stays, on old days too", async () => {
		const rows = [onDay("2026-12-18", 972)];
		await syncWith(writer().ai, rows, LONG_AGO);
		await UpdateEntryModel.updateOne(
			{},
			{
				$set: { staffEditedAt: LONG_AGO, title: "Ours" },
				$unset: { writtenFrom: 1 },
			}
		);
		const { ai, days } = writer();
		await syncWith(ai, rows, LONG_AGO);
		expect(days).toEqual([]);
		expect(await entries()).toMatchObject([{ title: "Ours" }]);
	});
});
