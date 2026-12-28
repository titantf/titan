// An update names what players have, on the day they got it, with pictures of it
// (#4588).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/live-releases.test.ts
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
const { syncGithubReleases } = await import("./github-releases");
const { commonBuild } = await import("./live-releases");
const { setUpdatesMediaStorage } = await import("./media");
const { fetchPicture } = await import("./release-pictures");

const DAY_ONE = new Date("2027-01-10T18:00:00Z");
const DAY_TWO = new Date("2027-01-11T18:00:00Z");
const LINES = [
	"feat(shop): gift cards for your friends",
	"feat(pets): your pet waits at the door",
	"fix(mvm): the wave number is right again",
];
const PICTURES = "https://gist.githubusercontent.com/maker/1/raw";
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64"
);

const sha = (n: number) => String(n).padStart(40, "0");
const release = (n: number, hour: number, lines = LINES, more = "") => ({
	body: `${lines.map((line) => `- ${line} (b1550e9c5)`).join("\n")}${more}`,
	draft: false,
	published_at: `2027-01-10T${String(hour).padStart(2, "0")}:00:00Z`,
	tag_name: `plugins-v3.3.0.${n}`,
	target_commitish: sha(n),
});
const section = (...pictures: string[]) =>
	`\n\n<!-- pictures -->\n\n## Pictures\n\n${pictures.join("\n\n")}\n\n<!-- /pictures -->`;

/** The site was built from release `site`; most servers run release `servers`. */
const have = (site: number, servers: number | null) => ({
	servers: servers === null ? null : `3.3.0.${servers}`,
	siteHas: (commit: string) => Promise.resolve(Number(commit) <= site),
});
const asked: string[] = [];
const run = (rows: unknown[], live: ReturnType<typeof have>, now = DAY_ONE) =>
	syncGithubReleases({
		ai: null,
		fetch: () => Promise.resolve(Response.json(rows)),
		live,
		now,
		pictures: (url) => {
			asked.push(url);
			return url.endsWith("/gone.png")
				? Promise.reject(new Error("404"))
				: Promise.resolve({ body: PNG, contentType: "image/png" });
		},
	});
const entries = () => UpdateEntryModel.find({}).sort({ date: 1 }).lean();

const files = new Map<string, Uint8Array<ArrayBuffer>>();
const before = setUpdatesMediaStorage({
	delete: (key) => {
		files.delete(key);
		return Promise.resolve();
	},
	get: (key) => Promise.resolve(files.get(key) ?? null),
	put: (key, bytes) => {
		files.set(key, new Uint8Array(bytes));
		return Promise.resolve();
	},
});

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase(mongoose.connection, [
		UpdateEntryModel,
		UpdateReleaseModel,
	]);
}, 120_000);

afterAll(async () => {
	setUpdatesMediaStorage(before);
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	asked.length = 0;
	await UpdateEntryModel.collection.deleteMany({});
	await UpdateReleaseModel.collection.deleteMany({});
});

describe("what is live", () => {
	test("a change waits for the site and for the servers", async () => {
		const rows = [release(2, 9)];
		for (const live of [have(1, 2), have(2, 1), have(2, null)]) {
			// biome-ignore lint/performance/noAwaitInLoops: one state after the other
			await run(rows, live);
			expect(await entries()).toEqual([]);
		}
		await run(rows, have(2, 2));
		expect(await entries()).toHaveLength(1);
	});

	test("it is named on the day it went live, not the day it was published", async () => {
		const later = release(3, 12, [
			"feat(guilds): a banner for your guild",
			"feat(market): sell a whole stack at once",
			"feat(forum): polls with a picture for each answer",
		]);
		const rows = [later, release(2, 9)];
		await run(rows, have(2, 2));
		await run(rows, have(3, 3), DAY_TWO);
		// A run later on changes nothing.
		await run(rows, have(3, 3), new Date(DAY_TWO.getTime() + 3_600_000));
		const [one, two, ...others] = await entries();
		expect(others).toEqual([]);
		expect(one?.date).toEqual(DAY_ONE);
		expect(one?.body?.text).toContain("Shop: gift cards");
		expect(one?.body?.text).not.toContain("banner");
		expect(two?.date).toEqual(DAY_TWO);
		expect(two?.body?.text).toContain("Guilds: a banner for your guild");
	});

	test("when that cannot be read, nothing changes", async () => {
		const result = await run([release(2, 9)], {
			servers: "3.3.0.9",
			siteHas: () => Promise.reject(new Error("GitHub answered 403")),
		});
		expect(result).toEqual({
			reason: "Not known what is live: GitHub answered 403",
		});
		expect(await entries()).toEqual([]);
	});

	test("the servers' build is the one more than half of them have", () => {
		expect(commonBuild(["3.3.0.9", "3.3.0.10", "3.3.0.10"])).toBe("3.3.0.10");
		expect(commonBuild(["3.3.0.9", "3.3.0.10"])).toBe("3.3.0.9");
		expect(commonBuild([])).toBeNull();
	});
});

describe("pictures of a day", () => {
	const shop = `![Gift cards in the shop](${PICTURES}/shop.png)`;

	test("proof that comes later is added, once, as cover and in the text", async () => {
		await run([release(2, 9)], have(2, 2));
		const plain = (await entries())[0]?.body?.text;
		const rows = [
			release(
				2,
				9,
				LINES,
				section(
					shop,
					`![Your pet at the door](${PICTURES}/gone.png)`,
					`![Casino tables](${PICTURES}/casino.png)`,
					"![Gift cards](https://example.com/a.png)"
				)
			),
		];
		await run(rows, have(2, 2));
		const [entry] = await entries();
		const url = entry?.cover?.url ?? "";
		expect(url).toStartWith("/api/updates/media/");
		expect(entry?.cover?.alt).toBe("Gift cards in the shop");
		expect(entry?.body?.text).toBe(
			`${plain}\n\n## In pictures\n\n![Gift cards in the shop](${url})`
		);
		expect(entry?.media).toHaveLength(1);
		// Not the one from another host, nor the one the text says nothing about.
		expect(asked.toSorted()).toEqual([
			`${PICTURES}/gone.png`,
			`${PICTURES}/shop.png`,
		]);
		asked.length = 0;
		expect(await run(rows, have(2, 2))).toMatchObject({
			days: { "2027-01-10": "same" },
		});
		expect(asked).toEqual([`${PICTURES}/gone.png`]);
		expect((await entries())[0]).toEqual(entry);
	});

	test("an entry of staff gets none", async () => {
		await run([release(2, 9)], have(2, 2));
		await UpdateEntryModel.updateOne({}, { $set: { staffEditedAt: DAY_ONE } });
		await run([release(2, 9, LINES, section(shop))], have(2, 2));
		expect((await entries())[0]?.media).toHaveLength(0);
		expect(asked).toEqual([]);
	});

	test("only the picture hosts of GitHub are read", async () => {
		const read = async () =>
			await fetchPicture("https://example.com/a.png", {
				accept: "image/png",
				maxBytes: 10,
			});
		await expect(read()).rejects.toThrow("not a picture host");
	});
});
