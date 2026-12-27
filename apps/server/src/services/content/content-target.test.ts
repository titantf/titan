// Pack install targets (`tf` / `pictures`): the summary field, the list
// filter and `GET /api/content/packs?targets=` over HTTP (local replica set,
// throwaway database).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/content
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { ContentPackModel, mongoose } = await import("@hype/db");
const { createApp } = await import("../../app");
const { packListQuery, publishPackInput, toSummary } = await import(
	"./manifest"
);
const { getManifest, listPacks, publishPack } = await import("./store");

const SHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
const file = (path: string) => ({
	path,
	sha256: SHA,
	size: 5,
	url: `https://cdn.example.com/${path}`,
});

describe("pack targets", () => {
	test("summary target defaults to tf (documents from before targets)", () => {
		const base = { key: "k", name: "K", treeHash: "t", version: "v" };
		expect(toSummary(base).target).toBe("tf");
		expect(toSummary({ ...base, target: null }).target).toBe("tf");
		expect(toSummary({ ...base, target: "pictures" }).target).toBe("pictures");
	});

	test("publish input defaults to tf and rejects unknown targets", () => {
		const base = { files: [file("a.png")], key: "k", name: "K" };
		expect(publishPackInput.parse(base).target).toBe("tf");
		expect(publishPackInput.parse({ ...base, target: "pictures" }).target).toBe(
			"pictures"
		);
		expect(
			publishPackInput.safeParse({ ...base, target: "home" }).success
		).toBe(false);
	});

	test("?targets= parses a comma list; missing means tf only", () => {
		const parse = (targets?: string) =>
			packListQuery.safeParse(targets === undefined ? {} : { targets });
		expect(parse().data?.targets).toEqual(["tf"]);
		expect(parse("tf,pictures").data?.targets).toEqual(["tf", "pictures"]);
		expect(parse("pictures").data?.targets).toEqual(["pictures"]);
		expect(parse(" tf , pictures,tf,").data?.targets).toEqual([
			"tf",
			"pictures",
		]);
		for (const bad of ["", ",", "maps", "tf,maps", "TF"]) {
			expect(parse(bad).success).toBe(false);
		}
	});
});

describe("listPacks by target", () => {
	beforeAll(async () => {
		await resetTestDatabase();
	}, 120_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 30_000);

	test("old launchers (no targets) never see a pictures pack", async () => {
		await publishPack({ files: [file("maps/a.bsp")], key: "maps", name: "M" });
		const pictures = await publishPack({
			files: [file("2020/2020-01-01 0123456789ab.png")],
			key: "weare-titan",
			name: "We Are Titan",
			target: "pictures",
		});
		expect(pictures.pack.target).toBe("pictures");
		expect((await getManifest("weare-titan"))?.target).toBe("pictures");
		// A document written before targets existed has no field at all.
		await ContentPackModel.collection.insertOne({
			fileCount: 0,
			files: [],
			key: "legacy",
			name: "Legacy",
			published: true,
			publishedAt: new Date(),
			sort: 0,
			totalSize: 0,
			treeHash: "0".repeat(64),
			version: "1",
		});

		const keys = async (targets?: ("tf" | "pictures")[]) =>
			(await listPacks(targets)).map((p) => `${p.key}:${p.target}`);
		expect(await keys()).toEqual(["legacy:tf", "maps:tf"]);
		expect(await keys(["tf", "pictures"])).toEqual([
			"legacy:tf",
			"maps:tf",
			"weare-titan:pictures",
		]);
		expect(await keys(["pictures"])).toEqual(["weare-titan:pictures"]);

		const app = createApp();
		const get = async (query: string) => {
			const response = await app.request(`/api/content/packs${query}`);
			const body = (await response.json()) as {
				collections?: { key: string; parts: { key: string }[] }[];
				packs?: { key: string }[];
			};
			return {
				cache: response.headers.get("cache-control"),
				collections: body.collections,
				keys: body.packs?.map((p) => p.key),
				status: response.status,
			};
		};
		expect(await get("")).toEqual({
			cache: "public, max-age=60, stale-while-revalidate=300",
			collections: [],
			keys: ["legacy", "maps"],
			status: 200,
		});
		expect((await get("?targets=tf,pictures")).keys).toEqual([
			"legacy",
			"maps",
			"weare-titan",
		]);
		expect((await get("?targets=pictures")).keys).toEqual(["weare-titan"]);
		expect((await get("?targets=maps")).status).toBe(400);
		expect((await get("?targets=")).status).toBe(400);

		// A mode's packs come with their collection (#1542).
		await Promise.all(
			["mode-ff2", "mode-vsh"].map((key) =>
				publishPack({ files: [file(`maps/${key}.bsp`)], key, name: key })
			)
		);
		const withModes = await get("");
		expect(withModes.keys).toContain("mode-ff2");
		expect(
			withModes.collections?.map((c) => [c.key, c.parts.map((p) => p.key)])
		).toEqual([["freak-fortress", ["mode-ff2", "mode-vsh"]]]);
	}, 30_000);
});
