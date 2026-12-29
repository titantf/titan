// The updates since the first day of Titan 3 (#4588) are written once, quietly,
// each with its pictures.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/history.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHash } from "node:crypto";
import { UPDATE_SUMMARY_MAX } from "@hype/contracts/updates-limits";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const { mongoose, UpdateEntryModel } = await import("@hype/db");
const { HISTORY, HISTORY_MIGRATION_ID, writeHistoryOnce } = await import(
	"./history"
);
const { setUpdatesMediaStorage } = await import("./media");
const { slugBase } = await import("./slug");
const { untoldNews } = await import("../servers/news-chat");
const { unpostedUpdates } = await import("./discord");

const NOW = new Date("2026-12-29T12:00:00Z");
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64"
);
const sha256 = createHash("sha256").update(PNG).digest("hex");
const OURS = `/api/updates/media/${sha256}.png`;
const PICTURE_RE = /!\[[^\]\n]+\]\(pic:(\d+)\)/g;
const picture = {
	alt: "The pet page",
	sha256,
	url: "https://gist.githubusercontent.com/maker/1/raw/pets.png",
};
const SMALL = {
	days: [
		{
			add: "### Website\n\n- A small fix.",
			id: "2026-12-24",
			kind: "github" as const,
			pictures: [picture],
		},
	],
	entries: [
		{
			body: "Pets are here.\n\n![The pet page](pic:1)",
			date: "2026-12-24T23:30:00Z",
			id: "pets",
			link: "/pets",
			major: true,
			pictures: [picture],
			summary: "Hatch a pet.",
			title: "Pets are on titan.tf",
			type: "new" as const,
		},
	],
};

const day = () =>
	UpdateEntryModel.create({
		body: { text: "## Pets\n\n- Pets are on." },
		date: new Date("2026-12-24T22:19:38Z"),
		slug: "update-of-24-december-2026-12-24",
		source: { id: "2026-12-24", kind: "github", url: "https://github.com" },
		summary: "Pets are on.",
		title: "Pets are on",
		type: "new",
		writtenFrom: "hash",
	});
const run = (bytes = PNG) =>
	writeHistoryOnce({
		fetch: () => Promise.resolve({ body: bytes, contentType: "image/png" }),
		history: SMALL,
		now: NOW,
	});
const markers = () =>
	mongoose.connection.collection<{ _id: string }>("data_migrations");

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
	await resetTestDatabase(mongoose.connection, [UpdateEntryModel]);
}, 120_000);

afterAll(async () => {
	setUpdatesMediaStorage(before);
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await clearTestDatabase();
});

describe("the step", () => {
	test("writes the new entry and adds to the day, once", async () => {
		await day();
		expect(await run()).toEqual({ created: 1, pictures: 1, updated: 1 });

		const made = await UpdateEntryModel.findOne({
			"source.id": "history-pets",
		}).lean();
		expect(made).toMatchObject({
			body: { text: `Pets are here.\n\n![The pet page](${OURS})` },
			cover: { alt: "The pet page", url: OURS },
			date: new Date("2026-12-24T23:30:00Z"),
			major: true,
			slug: "pets-are-on-titan-tf-2026-12-24",
		});
		expect(made?.media).toMatchObject([{ sha256, url: OURS }]);

		const old = await UpdateEntryModel.findOne({
			"source.id": "2026-12-24",
		}).lean();
		expect(old).toMatchObject({
			body: {
				text: `## Pets\n\n- Pets are on.\n\n## Also on this day\n\n### Website\n\n- A small fix.\n\n## In pictures\n\n![The pet page](${OURS})`,
			},
			cover: { url: OURS },
			date: new Date("2026-12-24T22:19:38Z"),
			staffEditedAt: NOW,
			title: "Pets are on",
		});

		expect(await run()).toBeNull();
		expect(await UpdateEntryModel.countDocuments()).toBe(2);
		expect(
			await UpdateEntryModel.findOne({ "source.id": "2026-12-24" }).lean()
		).toEqual(old);
	});

	test("keeps every day as it was, so the step can be undone", async () => {
		await day();
		await run();
		const marker = await markers().findOne({ _id: HISTORY_MIGRATION_ID });
		expect(marker).toMatchObject({
			before: [
				{
					body: { text: "## Pets\n\n- Pets are on." },
					cover: null,
					id: "2026-12-24",
					kind: "github",
					media: [],
					staffEditedAt: null,
				},
			],
		});
	});

	test("tells nobody: no unread mark, chat line, Discord post or mail", async () => {
		await day();
		await run();
		const made = { "source.id": "history-pets" };
		const count = (filter: object) =>
			UpdateEntryModel.countDocuments({ $and: [made, filter] });
		expect(await count({ movedAt: null })).toBe(0);
		expect(await count(untoldNews(NOW))).toBe(0);
		expect(await count(unpostedUpdates(NOW))).toBe(0);
		expect(await count({ "shows.email": true })).toBe(0);
	});

	test("a picture that changed stops it, and the next run finishes", async () => {
		await day();
		const other = Buffer.concat([PNG, Buffer.from([0])]);
		await expect(run(other)).rejects.toThrow("not the picture");
		expect(await UpdateEntryModel.countDocuments()).toBe(1);
		expect(await markers().countDocuments()).toBe(0);
		expect(await run()).toMatchObject({ created: 1 });
	});

	test("a database without the days is left alone", async () => {
		expect(await run()).toEqual({ missing: ["github 2026-12-24"] });
		expect(await UpdateEntryModel.countDocuments()).toBe(0);
		expect(await markers().findOne({ _id: HISTORY_MIGRATION_ID })).toBeNull();
	});
});

describe("the texts", () => {
	const { days, entries } = HISTORY;
	const all = [...entries, ...days];

	test("every entry fits the page and shows each of its pictures", () => {
		for (const entry of entries) {
			expect(entry.title.length).toBeLessThanOrEqual(80);
			expect(entry.summary.length).toBeLessThanOrEqual(UPDATE_SUMMARY_MAX);
			expect(entry.link).toStartWith("/");
			const shown = [...entry.body.matchAll(PICTURE_RE)].map(([, n]) =>
				Number(n)
			);
			expect(shown.toSorted((a, b) => a - b)).toEqual(
				entry.pictures.map((_, i) => i + 1)
			);
		}
	});

	test("every entry and day has a picture with words for it", () => {
		for (const { pictures } of all) {
			expect(pictures.length).toBeGreaterThan(0);
			for (const { alt, url } of pictures) {
				expect(alt.length).toBeGreaterThan(5);
				expect(url).toStartWith("https://gist.githubusercontent.com/");
			}
		}
	});

	test("no two entries share an id or an address", () => {
		const slugs = entries.map(({ date, title }) =>
			slugBase(title, new Date(date))
		);
		expect(new Set(slugs).size).toBe(entries.length);
		expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
	});

	test("the oldest comes first, and nothing is from after the site they are on", () => {
		const dates = entries.map(({ date }) => Date.parse(date));
		expect(dates).toEqual(dates.toSorted((a, b) => a - b));
		expect(dates.at(-1)).toBeLessThan(Date.parse("2026-12-28T06:15:03Z"));
	});
});
