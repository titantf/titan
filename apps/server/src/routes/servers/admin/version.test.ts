// The published build the game servers compare with (titantf/titan#1044):
// the plugins-stable release, written by published-build-sync. The legacy
// stored 2.1.100.1696 or a hand edit never outlives the next sync, and neither
// the admin panel nor the CI hook can store version numbers of their own.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";

import type { AppEnv } from "../../../lib/http";
import { setTestEnv } from "../../../testing/test-env";

const CI_SECRET = "ci-patch-secret-for-tests-0123456789abcdef";
setTestEnv({ CI_PATCH_SECRET: CI_SECRET });

const h = await import("./maps-commands.testing");
const { Hono } = await import("hono");
const { onError } = await import("../../../lib/http");
const { versionRoutes } = await import("../version");
const { getGameVersion, setGameVersion } = await import(
	"../../../services/servers/game"
);
const { createBuildFollower, STABLE_MANIFEST_URL, syncPublishedBuild } =
	await import("../../../services/servers/stable-build");

const { captureDiscordWebhooks } = await import(
	"../../../testing/discord-webhooks"
);

const { GameVersionModel, SERVERS_CONFIG_KEY, ServersConfigModel } = h.db;
const discord = captureDiscordWebhooks();
const COMMIT = "2d2e3ad8da9b234ae41e952e7f444460d003ce88";
const RELEASED = "Wed, 23 Dec 2026 16:04:36 GMT";

const manifest = (build: number) => ({
	commit: COMMIT,
	files: [],
	repo: "titantf/titan",
	schema: 1,
	tag: `plugins-v3.1.0.${build}`,
	version: `3.1.0.${build}`,
});

/** A fetch that answers the plugins-stable manifest of `build` (or `status`). */
const stableFetch = (build: number, status = 200): typeof fetch =>
	((url: string | URL | Request) => {
		expect(String(url)).toBe(STABLE_MANIFEST_URL);
		return Promise.resolve(
			new Response(JSON.stringify(manifest(build)), {
				headers: { "last-modified": RELEASED },
				status,
			})
		);
	}) as unknown as typeof fetch;

/** The row as the legacy import wrote it: no timestamps, the old build. */
const insertLegacyRow = () =>
	GameVersionModel.collection.insertOne({
		build: 1696,
		buildName: "",
		commit: "fa03bb49",
		key: "current",
		legacyId: 1,
		major: 2,
		minor: 1,
		required: false,
		revision: 100,
	});

beforeAll(async () => {
	await h.connect();
	await GameVersionModel.createCollection();
	await GameVersionModel.syncIndexes();
});
beforeEach(() => h.freshData());
afterAll(() => h.disconnect());

describe("published-build-sync", () => {
	test("replaces the legacy stored build with the plugins-stable one", async () => {
		await insertLegacyRow();
		const result = await syncPublishedBuild({
			fetch: stableFetch(100),
		});
		expect(result).toEqual({
			changed: true,
			from: "2.1.100.1696",
			to: "3.1.0.100",
		});
		const v = await getGameVersion();
		expect(v).toMatchObject({
			buildName: "plugins-v3.1.0.100",
			commit: COMMIT,
			required: false,
			version: "3.1.0.100",
		});
		expect(v.updatedAt).not.toBeNull();
		expect(v.releasedAt).toEqual(new Date(RELEASED));
		expect(await GameVersionModel.countDocuments()).toBe(1);
	});

	test("a hand edit lasts only until the next run; the next release follows", async () => {
		await syncPublishedBuild({ fetch: stableFetch(100) });
		await setGameVersion({
			build: 1696,
			buildName: "",
			commit: "fa03bb49",
			major: 2,
			minor: 1,
			required: false,
			revision: 100,
		});
		await syncPublishedBuild({ fetch: stableFetch(100) });
		expect((await getGameVersion()).version).toBe("3.1.0.100");

		expect(await syncPublishedBuild({ fetch: stableFetch(100) })).toEqual({
			changed: false,
			version: "3.1.0.100",
		});
		await syncPublishedBuild({ fetch: stableFetch(101) });
		expect((await getGameVersion()).version).toBe("3.1.0.101");
	});

	test("an unreadable manifest keeps the stored build and says why", async () => {
		await syncPublishedBuild({ fetch: stableFetch(100) });
		const result = await syncPublishedBuild({
			fetch: stableFetch(101, 503),
		});
		expect(result).toEqual({ changed: false, reason: "manifest answered 503" });
		expect((await getGameVersion()).version).toBe("3.1.0.100");
	});
});

describe("a server reports its build (#1072)", () => {
	/** A follower with a hand-moved clock that counts its GitHub reads. */
	function follower(release: number) {
		const state = { at: 1_000_000, reads: 0 };
		const answer = stableFetch(release);
		const follow = createBuildFollower({
			fetch: ((url: string) => {
				state.reads += 1;
				return answer(url);
			}) as unknown as typeof fetch,
			now: () => state.at,
		});
		return { follow, state };
	}

	test("a newer release is published at once, the current one reads nothing", async () => {
		await syncPublishedBuild({ fetch: stableFetch(100) });
		const { follow, state } = follower(101);
		expect(await follow("3.1.0.100")).toBeNull();
		expect(state.reads).toBe(0);
		expect(await follow("3.1.0.101")).toEqual({
			changed: true,
			from: "3.1.0.100",
			to: "3.1.0.101",
		});
		expect((await getGameVersion()).version).toBe("3.1.0.101");
		expect(await follow("3.1.0.101")).toBeNull();
		expect(state.reads).toBe(1);
	});

	test("a server ahead of the release never sets the build and reads GitHub every 15 s at most", async () => {
		await syncPublishedBuild({ fetch: stableFetch(100) });
		const { follow, state } = follower(100);
		await follow("9.9.9.9");
		await follow("9.9.9.9");
		expect(state.reads).toBe(1);
		state.at += 15_000;
		await follow("9.9.9.9");
		expect(state.reads).toBe(2);
		expect((await getGameVersion()).version).toBe("3.1.0.100");
	});

	test("nothing stored yet: left to the job at the API start", async () => {
		const { follow, state } = follower(100);
		expect(await follow("3.1.0.100")).toBeNull();
		expect(state.reads).toBe(0);
	});
});

describe("PUT /admin/version", () => {
	test("only marks the published build required; typed numbers are ignored", async () => {
		await syncPublishedBuild({ fetch: stableFetch(100) });
		const app = h.buildApp("root");
		const res = await h.send(app, "PUT", "/admin/version", {
			build: 1696,
			buildName: "hand",
			commit: "fa03bb49",
			major: 2,
			minor: 1,
			required: true,
			revision: 100,
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			buildName: "plugins-v3.1.0.100",
			commit: COMMIT,
			required: true,
			version: "3.1.0.100",
		});
		expect(await getGameVersion()).toMatchObject({
			releasedAt: new Date(RELEASED),
			required: true,
			version: "3.1.0.100",
		});
		const logs = await h.logMessages();
		expect(logs).toHaveLength(1);
		expect(logs[0]).toEndWith(
			" set build 3.1.0.100 to required (was optional)"
		);
	});

	test("says whether Discord got the New Patch message", async () => {
		await syncPublishedBuild({ fetch: stableFetch(100) });
		const app = h.buildApp("root");
		const save = async (announce: boolean) => {
			const res = await h.send(app, "PUT", "/admin/version", {
				announce,
				required: false,
			});
			expect(res.status).toBe(200);
			return ((await res.json()) as { announced: boolean }).announced;
		};
		// No webhook is set: nothing can be posted.
		expect(await save(true)).toBe(false);

		await ServersConfigModel.updateOne(
			{ key: SERVERS_CONFIG_KEY },
			{ $set: { patchWebhookUrl: "https://discord.com/api/webhooks/1/test" } },
			{ upsert: true }
		);
		expect(await save(false)).toBe(false);
		expect(discord.posted).toHaveLength(0);
		expect(await save(true)).toBe(true);
		expect(discord.posted).toHaveLength(1);
		discord.status = 404;
		expect(await save(true)).toBe(false);

		const logs = await h.logMessages();
		expect(logs.map((m) => m.split("(was optional)")[1])).toEqual([
			" (Discord did not get the message)",
			"",
			" (announced)",
			" (Discord did not get the message)",
		]);
	});

	test("`required` is the one field it needs", async () => {
		const app = h.buildApp("root");
		const res = await h.send(app, "PUT", "/admin/version", {});
		expect(res.status).toBe(400);
	});
});

describe("POST /version/ci", () => {
	const ci = new Hono<AppEnv>().route("/version", versionRoutes);
	ci.onError(onError);
	const post = (body: unknown, token = CI_SECRET) =>
		ci.request("/version/ci", {
			body: JSON.stringify(body),
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
			},
			method: "POST",
		});
	let fetchSpy: ReturnType<typeof spyOn> | undefined;
	afterEach(() => fetchSpy?.mockRestore());

	test("publishes plugins-stable, never the posted numbers", async () => {
		await insertLegacyRow();
		fetchSpy = spyOn(globalThis, "fetch").mockImplementation(stableFetch(100));
		const res = await post({
			commit: "fa03bb49",
			name: "hand",
			patchno: "9.9.9.9",
			required: "1",
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			buildName: "plugins-v3.1.0.100",
			commit: COMMIT,
			required: false,
		});
		expect((await getGameVersion()).version).toBe("3.1.0.100");

		const again = await post({ patchno: "3.1.0.100", required: "1" });
		expect(await again.json()).toMatchObject({ required: true });
		expect((await getGameVersion()).required).toBe(true);
	});

	test("rejects a wrong token", async () => {
		const res = await post({ patchno: "3.1.0.100", required: "0" }, "nope");
		expect(res.status).toBe(401);
	});
});
