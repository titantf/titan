// The Steam importer over recorded answers of Steam's events endpoint (ten
// real posts of the titantf group, saved under fixtures/): rows, types,
// Major, slugs, pictures re-hosted once by content hash, the poster read once
// from the post page, videos checked with YouTube's oEmbed, re-runs that
// change nothing, and a post that fails is reported instead of stored half done.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/steam-import.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { FeedFetchError } from "../social/news/errors";

const { mongoose, UpdateEntryModel } = await import("@hype/db");
const { setUpdatesMediaStorage } = await import("./media");
const { importSteamAnnouncements, steamEventsUrl, steamPostUrl } = await import(
	"./steam-import"
);
type SteamFetch = import("./steam-client").SteamFetch;

const FIXTURES = join(import.meta.dir, "fixtures");
const EVENTS = readdirSync(join(FIXTURES, "steam-events")).map((file) =>
	JSON.parse(readFileSync(join(FIXTURES, "steam-events", file), "utf8"))
);
const END = readFileSync(join(FIXTURES, "steam-events-end.json"));
const EMOTICON = readFileSync(join(FIXTURES, "emoticon-NTBSWORD.png"));
const EMOTICON_URL =
	"https://community.fastly.steamstatic.com/economy/emoticon/NTBSWORD";
const OLDEST_SLUG_RE =
	/^expired-introducing-the-world-s-first-ffa-deathm[a-z0-9-]*-2016-04-24$/;

const POST_PAGE_PREFIX = steamPostUrl("");
/** The byline as the post pages serve it (see steam-author.test.ts). */
const POST_PAGE = Buffer.from(
	'<div class="announcement_byline"> 24 Apr, 2016 @ 5:42am - <a href="https://steamcommunity.com/id/my3t" class="whiteLink">myst</a></div>'
);
const OEMBED_PREFIX = "https://www.youtube.com/oembed?";
/** The Tour of Destruction Trailer's videos as YouTube answered on 9 Dec 2026. */
const REFUSED_VIDEO = "ZqxfpIGnOIw";
const ALLOWED_VIDEO = "wkQYqu_aidY";

const stored = new Map<string, Uint8Array>();
let requests: string[] = [];
let pictureFails = false;
let pagesFail = false;

/** Steam as recorded: one page with the ten posts, then the end answer. */
const recordedSteam: SteamFetch = (url) => {
	requests.push(url);
	if (url === steamEventsUrl(0)) {
		const body = Buffer.from(JSON.stringify({ events: EVENTS, success: 1 }));
		return Promise.resolve({ body, contentType: "application/json" });
	}
	if (url === steamEventsUrl(100)) {
		return Promise.resolve({ body: END, contentType: "application/json" });
	}
	if (url === EMOTICON_URL && !pictureFails) {
		return Promise.resolve({ body: EMOTICON, contentType: "image/png" });
	}
	if (url.startsWith(POST_PAGE_PREFIX) && !pagesFail) {
		return Promise.resolve({ body: POST_PAGE, contentType: "text/html" });
	}
	if (url.startsWith(OEMBED_PREFIX) && url.includes(ALLOWED_VIDEO)) {
		return Promise.resolve({
			body: Buffer.from("{}"),
			contentType: "application/json",
		});
	}
	if (url.startsWith(OEMBED_PREFIX) && url.includes(REFUSED_VIDEO)) {
		return Promise.reject(
			new FeedFetchError("HTTP_ERROR", "The source answered 401.", {
				sourceStatus: 401,
			})
		);
	}
	return Promise.reject(new Error(`no recorded answer for ${url}`));
};

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	setUpdatesMediaStorage({
		delete: (key) => {
			stored.delete(key);
			return Promise.resolve();
		},
		get: (key) => {
			const bytes = stored.get(key);
			return Promise.resolve(bytes ? new Uint8Array(bytes) : null);
		},
		put: (key, bytes) => {
			stored.set(key, bytes);
			return Promise.resolve();
		},
	});
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await UpdateEntryModel.deleteMany({});
	stored.clear();
	requests = [];
	pictureFails = false;
	pagesFail = false;
});

const run = () => importSteamAnnouncements({ fetch: recordedSteam });

describe("importSteamAnnouncements", () => {
	test("one row per post, read page by page until Steam has no more", async () => {
		const result = await run();
		expect(result).toEqual({
			created: 10,
			fetched: 10,
			notImported: [],
			unchanged: 0,
			updated: 0,
		});
		expect(
			requests.filter((u) => u.includes("ajaxgetpartnereventspageable"))
		).toEqual([steamEventsUrl(0), steamEventsUrl(100)]);
		expect(
			await UpdateEntryModel.countDocuments({ "source.kind": "steam" })
		).toBe(10);
	});

	test("the oldest post: dates, edit time, source, slug, type, text", async () => {
		await run();
		const row = await UpdateEntryModel.findOne({
			"source.id": "860561626173798983",
		}).lean();
		expect(row?.date.toISOString()).toBe("2016-04-24T12:42:06.000Z");
		expect(row?.editedAt?.toISOString()).toBe("2016-05-12T10:19:42.000Z");
		expect(row?.source).toEqual({
			id: "860561626173798983",
			kind: "steam",
			url: steamPostUrl("860561626173798983"),
		});
		expect(row?.slug).toMatch(OLDEST_SLUG_RE);
		expect(row?.type).toBe("update");
		expect(row?.major).toBe(false);
		expect(row?.body?.format).toBe("rich-text");
		expect(row?.body?.text).toContain("```");
		expect(row?.summary.length).toBeGreaterThan(20);
		expect(row?.summary.length).toBeLessThanOrEqual(200);
	});

	test("types and Major come from the titles", async () => {
		await run();
		const rows = await UpdateEntryModel.find({})
			.select("source.id type major")
			.lean();
		const by = new Map(rows.map((r) => [r.source.id, r]));
		expect(by.get("3374905159841775100")).toMatchObject({
			major: true,
			type: "event",
		});
		expect(by.get("2409936642428352714")).toMatchObject({
			major: true,
			type: "update",
		});
		expect(by.get("2995333111404472470")).toMatchObject({
			major: false,
			type: "patch",
		});
		expect(by.get("1571059408597441106")).toMatchObject({
			major: false,
			type: "update",
		});
		expect(rows.filter((r) => r.major).length).toBe(2);
	});

	test("an emoticon is fetched once, stored by its hash and served from our address", async () => {
		await run();
		const row = await UpdateEntryModel.findOne({
			"source.id": "1591373163217171748",
		}).lean();
		const [media] = row?.media ?? [];
		const sha = createHash("sha256").update(EMOTICON).digest("hex");
		// A lean subdocument: compare it as the plain object it is.
		expect<unknown>(media).toEqual({
			kind: "emoticon",
			originalUrl: EMOTICON_URL,
			sha256: sha,
			url: `/api/updates/media/${sha}.png`,
		});
		expect([...stored.keys()]).toEqual([`updates/${sha}.png`]);
		expect(row?.body?.text).toContain(
			`![:NTBSWORD:](</api/updates/media/${sha}.png>)`
		);
		// An emoticon is not a cover picture.
		expect(row?.cover).toBeNull();
		expect(requests.filter((u) => u === EMOTICON_URL).length).toBe(1);
	});

	test("the poster's name comes from the post page, read once a post", async () => {
		await run();
		const rows = await UpdateEntryModel.find({}).select("author").lean();
		expect(rows.map((r) => r.author)).toEqual(new Array(10).fill("myst"));
		expect(
			requests.filter((u) => u.startsWith(POST_PAGE_PREFIX)).sort()
		).toEqual(EVENTS.map((e) => steamPostUrl(e.announcement_body.gid)).sort());
	});

	test("a post page that cannot be read leaves the author empty, the next run fills it", async () => {
		pagesFail = true;
		expect(await run()).toMatchObject({ created: 10, notImported: [] });
		expect(await UpdateEntryModel.countDocuments({ author: null })).toBe(10);
		pagesFail = false;
		expect(await run()).toMatchObject({ unchanged: 0, updated: 10 });
		expect(await UpdateEntryModel.countDocuments({ author: "myst" })).toBe(10);
	});

	test("each video says whether YouTube lets the site embed it", async () => {
		const id = "1645382930989207179";
		const body = EVENTS.find(
			(e) => e.announcement_body.gid === id
		).announcement_body;
		const saved = body.body;
		body.body = `${saved}
[previewyoutube=${REFUSED_VIDEO};full][/previewyoutube]
[previewyoutube=${ALLOWED_VIDEO};full][/previewyoutube]`;
		try {
			await run();
			const row = await UpdateEntryModel.findOne({ "source.id": id }).lean();
			expect<unknown>(row?.videos).toEqual([
				{
					canEmbed: false,
					url: `https://www.youtube-nocookie.com/embed/${REFUSED_VIDEO}`,
				},
				{
					canEmbed: true,
					url: `https://www.youtube-nocookie.com/embed/${ALLOWED_VIDEO}`,
				},
			]);
			// Asked again on a re-run (an owner can turn embedding on or off),
			// once each, and an unchanged answer changes nothing. The recorded
			// posts hold lone YouTube links of their own, asked as well.
			requests = [];
			expect(await run()).toMatchObject({ unchanged: 10, updated: 0 });
			const asked = requests.filter((u) => u.startsWith(OEMBED_PREFIX));
			expect(asked.filter((u) => u.includes(REFUSED_VIDEO)).length).toBe(1);
			expect(asked.filter((u) => u.includes(ALLOWED_VIDEO)).length).toBe(1);
		} finally {
			body.body = saved;
		}
	});

	test("a re-run changes nothing and fetches no picture or post page again", async () => {
		await run();
		const before = await UpdateEntryModel.find({}).sort({ _id: 1 }).lean();
		requests = [];
		const again = await run();
		expect(again).toMatchObject({ created: 0, unchanged: 10, updated: 0 });
		expect(requests).not.toContain(EMOTICON_URL);
		expect(requests.some((u) => u.startsWith(POST_PAGE_PREFIX))).toBe(false);
		const after = await UpdateEntryModel.find({}).sort({ _id: 1 }).lean();
		expect(after.map((r) => [r.slug, r.updatedAt])).toEqual(
			before.map((r) => [r.slug, r.updatedAt])
		);
	});

	test("an edited post updates its row and keeps its slug", async () => {
		await run();
		const id = "1645382930989207179";
		const slug = (await UpdateEntryModel.findOne({ "source.id": id }).lean())
			?.slug;
		const original = EVENTS.find((e) => e.announcement_body.gid === id);
		const body = original.announcement_body;
		const saved = { body: body.body, updatetime: body.updatetime };
		body.body = `${body.body}\n[b]Edited[/b]`;
		body.updatetime = body.posttime + 60;
		try {
			const result = await run();
			expect(result).toMatchObject({ unchanged: 9, updated: 1 });
			const row = await UpdateEntryModel.findOne({ "source.id": id }).lean();
			expect(row?.slug).toBe(slug);
			expect(row?.body?.text).toContain("**Edited**");
			expect(row?.editedAt?.getTime()).toBe((body.posttime + 60) * 1000);
		} finally {
			Object.assign(body, saved);
		}
	});

	test("a post whose picture cannot be fetched is reported, not stored", async () => {
		pictureFails = true;
		const result = await run();
		expect(result.created).toBe(9);
		expect(result.notImported).toEqual([
			{
				id: "1591373163217171748",
				reason: `no recorded answer for ${EMOTICON_URL}`,
				title: "New Raiding Steam Group",
				url: steamPostUrl("1591373163217171748"),
			},
		]);
		expect(
			await UpdateEntryModel.exists({ "source.id": "1591373163217171748" })
		).toBeNull();
	});

	test("an answer Steam marks as failed stops the run", async () => {
		const failing: SteamFetch = () =>
			Promise.resolve({
				body: Buffer.from('{"success":2}'),
				contentType: "application/json",
			});
		await expect(importSteamAnnouncements({ fetch: failing })).rejects.toThrow(
			"success=2"
		);
		expect(await UpdateEntryModel.countDocuments({})).toBe(0);
	});
});
