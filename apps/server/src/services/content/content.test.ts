// bun test apps/server/src/services/content
// Pure manifest helpers + directory scan; publish/list against the local
// replica set in a throwaway database.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ContentPackModel, createDb, mongoose } from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	computeTreeHash,
	contentUrl,
	defaultVersion,
	etagMatches,
	isAllowedContentUrl,
	isSafeContentPath,
	MAX_FILE_SIZE,
	MAX_PACK_FILES,
	manifestEtag,
	parseContentHosts,
	publishPackInput,
	toManifest,
} from "./manifest";
import {
	normalizeConcurrency,
	parseConcurrency,
	parseFilterPattern,
	scanContent,
	sha256File,
} from "./scan";
import {
	deletePack,
	getManifest,
	getManifestEtag,
	getManifestJson,
	listPacks,
	publishPack,
	unpublishPack,
} from "./store";

const DATABASE_URL = SERVER_TEST_DB_URL;
const HELLO_SHA =
	"2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
const file = (path: string, sha256 = HELLO_SHA, size = 5) => ({
	path,
	sha256,
	size,
	url: contentUrl("https://cdn.example.com/tf", path),
});

describe("isSafeContentPath", () => {
	test("accepts normal content paths", () => {
		for (const path of [
			"materials/models/props/crate.vtf",
			"sound/titan/kill (1).wav",
			"maps/pl_upward_titan_v2.bsp",
			"models/a[b]/c+d.mdl",
		]) {
			expect(isSafeContentPath(path)).toBe(true);
		}
	});
	test("rejects traversal, absolute, drive and odd paths", () => {
		for (const path of [
			"",
			"/etc/passwd",
			"../x",
			"a/../b",
			"a/./b",
			"a//b",
			"a\\b",
			"C:/x",
			"a/b.",
			"a/b ",
			"a/<b>",
			"x".repeat(300),
		]) {
			expect(isSafeContentPath(path)).toBe(false);
		}
	});
	test("rejects Windows device names, hidden files and installer temp names", () => {
		for (const path of [
			"materials/con.vtf",
			"materials/NUL",
			"aux/a.vmt",
			"com1.vmt",
			"lpt9.txt",
			"materials/con .vtf",
			".titan-pack.json",
			".titan-pack.json.tmp",
			"a/.hidden",
			"a/x.vtf.part",
			"a/x.TMP",
		]) {
			expect(isSafeContentPath(path)).toBe(false);
		}
		for (const path of [
			"materials/console/a.vtf",
			"a/x.part.vtf",
			"com10.vtf",
		]) {
			expect(isSafeContentPath(path)).toBe(true);
		}
	});
});

describe("isAllowedContentUrl", () => {
	test("accepts https CDN URLs only", () => {
		expect(isAllowedContentUrl("https://cdn.example.com/tf/a.vtf")).toBe(true);
		for (const url of [
			"http://cdn.example.com/a",
			"https://user:pw@cdn.example.com/a",
			"https://cdn.example.com:8443/a",
			"https://192.168.1.1/cgi-bin/reboot",
			"https://[::1]/a",
			"https://localhost/a",
			"https://intranet/a",
			"ftp://cdn.example.com/a",
			`https://cdn.example.com/${"a".repeat(600)}`,
			"not a url",
		]) {
			expect(isAllowedContentUrl(url)).toBe(false);
		}
	});
	test("CONTENT_CDN_HOSTS restricts hosts (subdomains allowed)", () => {
		// The env value is read through ENV; the parsed list is injectable.
		const hosts = parseContentHosts("fastdl.titan.tf, cdn.example.com");
		expect(hosts).toEqual(["fastdl.titan.tf", "cdn.example.com"]);
		expect(isAllowedContentUrl("https://fastdl.titan.tf/a", hosts)).toBe(true);
		expect(isAllowedContentUrl("https://eu.cdn.example.com/a", hosts)).toBe(
			true
		);
		expect(isAllowedContentUrl("https://evil.example.org/a", hosts)).toBe(
			false
		);
		expect(isAllowedContentUrl("https://notcdn.example.com/a", hosts)).toBe(
			false
		);
	});
});

describe("manifest helpers", () => {
	test("tree hash is order-independent and URL-independent", () => {
		const a = [file("a/1.vtf"), file("b/2.vtf", "0".repeat(64), 7)];
		const b = [
			{ ...a[1], url: "https://other/x" } as (typeof a)[number],
			a[0] as (typeof a)[number],
		];
		expect(computeTreeHash(a)).toBe(computeTreeHash(b));
		expect(computeTreeHash(a)).not.toBe(computeTreeHash([file("a/1.vtf")]));
	});
	test("default version embeds the date and tree hash prefix", () => {
		expect(defaultVersion("abcdef0123", new Date("2026-03-04T10:00:00Z"))).toBe(
			"2026.03.04-abcdef01"
		);
	});
	test("contentUrl encodes segments and trims trailing slash", () => {
		expect(contentUrl("https://cdn/tf/", "sound/a b#.wav")).toBe(
			"https://cdn/tf/sound/a%20b%23.wav"
		);
	});
	test("contentUrl busts caches per file version", () => {
		expect(contentUrl("https://cdn/tf", "a.vtf", HELLO_SHA)).toBe(
			`https://cdn/tf/a.vtf?v=${HELLO_SHA.slice(0, 16)}`
		);
	});
	test("manifest ETag follows the exact body when known", () => {
		const base = { treeHash: "f".repeat(64), version: "1" };
		expect(manifestEtag({ ...base, manifestHash: "a".repeat(64) })).not.toBe(
			manifestEtag({ ...base, manifestHash: "b".repeat(64) })
		);
		expect(manifestEtag({ ...base, updatedAt: new Date(1) })).not.toBe(
			manifestEtag({ ...base, updatedAt: new Date(2) })
		);
	});
	test("etag matching handles lists, weak tags and *", () => {
		const etag = manifestEtag({ treeHash: "f".repeat(64), version: "1" });
		expect(etagMatches(etag, etag)).toBe(true);
		expect(etagMatches(`"x", W/${etag}`, etag)).toBe(true);
		expect(etagMatches("*", etag)).toBe(true);
		expect(etagMatches('"nope"', etag)).toBe(false);
		expect(etagMatches(undefined, etag)).toBe(false);
	});
	test("publish input rejects duplicates (case-insensitive) and bad hashes", () => {
		const base = { key: "core", name: "Core" };
		expect(
			publishPackInput.safeParse({
				...base,
				files: [file("a/x.vtf"), file("A/X.vtf")],
			}).success
		).toBe(false);
		expect(
			publishPackInput.safeParse({ ...base, files: [file("a", "zz")] }).success
		).toBe(false);
		expect(
			publishPackInput.safeParse({ ...base, files: [file("../a")] }).success
		).toBe(false);
		expect(
			publishPackInput.safeParse({ files: [], key: "Bad Key", name: "x" })
				.success
		).toBe(false);
		const ok = publishPackInput.parse({
			...base,
			files: [file("a/x.vtf", HELLO_SHA.toUpperCase())],
		});
		expect(ok.files[0]?.sha256).toBe(HELLO_SHA);
	});
	test("publish input rejects unsafe URLs, huge sizes and file/folder clashes", () => {
		const base = { key: "core", name: "Core" };
		const parse = (files: ReturnType<typeof file>[]) =>
			publishPackInput.safeParse({ ...base, files }).success;
		expect(parse([{ ...file("a"), url: "http://cdn.example.com/a" }])).toBe(
			false
		);
		expect(
			parse([
				{
					...file("a"),
					url: `http://192.168.1.1/cgi-bin/reboot?x=${"A".repeat(100_000)}`,
				},
			])
		).toBe(false);
		expect(parse([{ ...file("a"), url: "https://localhost:8080/x" }])).toBe(
			false
		);
		expect(parse([{ ...file("a"), size: MAX_FILE_SIZE + 1 }])).toBe(false);
		expect(parse([{ ...file("a"), size: 2 ** 53 - 1 }])).toBe(false);
		expect(parse([file("a"), file("a/b")])).toBe(false);
		expect(parse([file("A/b"), file("a/b/c")])).toBe(false);
		expect(parse([file("a/b"), file("a/c")])).toBe(true);
		// 20k files with long paths + URLs would overflow a 16 MB document.
		const long = (i: number) => ({
			...file(`d/${"p".repeat(220)}/${i}`),
			url: `https://cdn.example.com/${"u".repeat(470)}/${i}`,
		});
		expect(
			parse(Array.from({ length: MAX_PACK_FILES }, (_, i) => long(i)))
		).toBe(false);
		expect(parse(Array.from({ length: 100 }, (_, i) => long(i)))).toBe(true);
	});
	test("toManifest sorts files and strips extra fields", () => {
		const manifest = toManifest({
			files: [file("b"), file("a")],
			key: "k",
			name: "K",
			treeHash: "t",
			version: "v",
		});
		expect(manifest.files.map((f) => f.path)).toEqual(["a", "b"]);
		expect(manifest.fileCount).toBe(2);
	});
});

// NTFS cannot hold this fixture: `bad:name.mdl` becomes a data stream on a file
// called `bad`, and creating a symlink needs a privilege a normal user lacks.
const WINDOWS = process.platform === "win32";

describe("scanContent", () => {
	let root: string;
	beforeAll(async () => {
		root = await mkdtemp(join(tmpdir(), "content-scan-"));
		await mkdir(join(root, "materials/sub"), { recursive: true });
		await mkdir(join(root, "models"), { recursive: true });
		await writeFile(join(root, "materials/sub/a.vmt"), "hello");
		await writeFile(join(root, "materials/.hidden"), "x");
		await writeFile(join(root, "materials/Thumbs.db"), "x");
		await writeFile(join(root, "models/b.mdl"), "world!");
		if (!WINDOWS) {
			await writeFile(join(root, "models/bad:name.mdl"), "x");
		}
	});
	afterAll(() => rm(root, { force: true, recursive: true }));

	test("hashes files relative to the root and skips junk", async () => {
		expect(await sha256File(join(root, "materials/sub/a.vmt"))).toBe(HELLO_SHA);
		const { files, skipped } = await scanContent({
			baseUrl: "https://cdn.example.com/tf",
			dirs: ["materials", "models", "sound"],
			root,
		});
		expect(files.map((f) => [f.path, f.size])).toEqual([
			["materials/sub/a.vmt", 5],
			["models/b.mdl", 6],
		]);
		expect(files[0]?.url).toBe(
			`https://cdn.example.com/tf/materials/sub/a.vmt?v=${HELLO_SHA.slice(0, 16)}`
		);
		expect(skipped).toEqual(WINDOWS ? [] : ["models/bad:name.mdl"]);
	});

	test.skipIf(WINDOWS)(
		"reports symlinks instead of dropping them silently",
		async () => {
			await symlink(join(root, "models/b.mdl"), join(root, "models/link.mdl"));
			try {
				const { files, symlinks } = await scanContent({
					baseUrl: "https://cdn.example.com/tf",
					concurrency: Number.NaN,
					dirs: ["models"],
					root,
				});
				expect(files.map((f) => f.path)).toEqual(["models/b.mdl"]);
				expect(symlinks).toEqual(["models/link.mdl"]);
			} finally {
				await rm(join(root, "models/link.mdl"));
			}
		}
	);

	test("include and exclude filters split Machine Attacks maps cleanly", async () => {
		const mapsRoot = await mkdtemp(join(tmpdir(), "titan-ma-split-"));
		try {
			await mkdir(join(mapsRoot, "maps"), { recursive: true });
			await writeFile(join(mapsRoot, "maps/mvm_ma_ep1_3_v3.bsp"), "ep1");
			await writeFile(join(mapsRoot, "maps/mvm_ma_ep16b_3_v4.bsp"), "ep16b");
			await writeFile(join(mapsRoot, "maps/mvm_decoy.bsp"), "decoy");

			const maOnly = await scanContent({
				baseUrl: "https://cdn.example.com/tf",
				dirs: ["maps"],
				include: parseFilterPattern("^maps/mvm_ma_", "--include"),
				root: mapsRoot,
			});
			expect(maOnly.files.map((f) => f.path)).toEqual([
				"maps/mvm_ma_ep16b_3_v4.bsp",
				"maps/mvm_ma_ep1_3_v3.bsp",
			]);

			const otherMvm = await scanContent({
				baseUrl: "https://cdn.example.com/tf",
				dirs: ["maps"],
				exclude: parseFilterPattern("^maps/mvm_ma_", "--exclude"),
				root: mapsRoot,
			});
			expect(otherMvm.files.map((f) => f.path)).toEqual(["maps/mvm_decoy.bsp"]);
			expect(parseFilterPattern(undefined, "--include")).toBeUndefined();
			expect(() => parseFilterPattern("[unclosed", "--include")).toThrow(
				"--include"
			);
		} finally {
			await rm(mapsRoot, { force: true, recursive: true });
		}
	});

	test("concurrency is validated, never NaN", () => {
		expect(normalizeConcurrency(Number.NaN)).toBe(8);
		expect(normalizeConcurrency(0)).toBe(1);
		expect(normalizeConcurrency(99)).toBe(32);
		expect(parseConcurrency(undefined)).toBe(8);
		expect(parseConcurrency("4")).toBe(4);
		for (const bad of ["abc", "0", "33", "1.5", "-1", ""]) {
			expect(() => parseConcurrency(bad)).toThrow();
		}
	});
});

describe("store", () => {
	beforeAll(async () => {
		await createDb({ DATABASE_URL, NODE_ENV: "test" });
		await resetTestDatabase();
	}, 120_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 30_000);

	test("publish lists each folder under one spelling", async () => {
		const files = ["m/CoF/a.vtf", "m/CoF/b.vtf", "m/cof/c.vtf"].map((path) =>
			file(path)
		);
		const { pack } = await publishPack({ files, key: "case", name: "Case" });
		expect(pack.files.map(({ path }) => path)).toEqual([
			"m/CoF/a.vtf",
			"m/CoF/b.vtf",
			"m/CoF/c.vtf",
		]);
		expect(pack.files[2]?.url).toBe(files[2]?.url);
		expect(await deletePack("case")).toBe(true);
	});

	test("publish → list → manifest, idempotent re-publish, delta bump", async () => {
		const first = await publishPack(
			{ files: [file("a/x.vtf"), file("b/y.mdl")], key: "core", name: "Core" },
			new Date("2026-01-01T00:00:00Z")
		);
		expect(first.changed).toBe(true);
		expect(first.pack.totalSize).toBe(10);
		expect(first.pack.version.startsWith("2026.01.01-")).toBe(true);

		const again = await publishPack(
			{
				description: "new text",
				files: [file("b/y.mdl"), file("a/x.vtf")],
				key: "core",
				name: "Core",
			},
			new Date("2026-02-01T00:00:00Z")
		);
		expect(again.changed).toBe(false);
		expect(again.pack.version).toBe(first.pack.version);
		expect(again.pack.description).toBe("new text");

		const bumped = await publishPack(
			{
				files: [file("a/x.vtf", "1".repeat(64), 9), file("b/y.mdl")],
				key: "core",
				name: "Core",
			},
			new Date("2026-03-01T00:00:00Z")
		);
		expect(bumped.changed).toBe(true);
		expect(bumped.pack.version).not.toBe(first.pack.version);

		await publishPack({
			files: [file("maps/x.bsp")],
			key: "drafts",
			name: "Draft",
			published: false,
		});
		const packs = await listPacks();
		expect(packs.map((p) => p.key)).toEqual(["core"]);
		expect("files" in (packs[0] ?? {})).toBe(false);

		const manifest = await getManifest("core");
		expect(manifest?.files).toHaveLength(2);
		expect(await getManifest("drafts")).toBeNull();

		expect(await deletePack("core")).toBe(true);
		expect(await deletePack("core")).toBe(false);
	}, 30_000);

	test("a publish without sort keeps the pack's place in the list", async () => {
		const pack = { files: [file("maps/x.bsp")], key: "placed", name: "Placed" };
		await publishPack({ ...pack, sort: 7 });
		const later = await publishPack({ ...pack, name: "Renamed" });
		expect(later.pack.name).toBe("Renamed");
		const stored = await ContentPackModel.findOne({ key: "placed" }).lean();
		expect(stored?.sort).toBe(7);
		await deletePack("placed");
	}, 30_000);

	test("ETag changes with URLs / metadata even when the tree is unchanged", async () => {
		const files = [file("a/x.vtf"), file("b/y.mdl")];
		await publishPack({ files, key: "etag", name: "Etag" });
		const first = await getManifestEtag("etag");
		await publishPack({ files, key: "etag", name: "Etag" });
		expect(await getManifestEtag("etag")).toBe(first);

		const moved = files.map((f) => ({
			...f,
			url: contentUrl("https://new-cdn.example.com/tf", f.path),
		}));
		const result = await publishPack({
			files: moved,
			key: "etag",
			name: "Etag",
		});
		expect(result.changed).toBe(false);
		const second = await getManifestEtag("etag");
		expect(second).not.toBe(first);

		const served = await getManifestJson("etag", second ?? "");
		expect(served?.etag).toBe(second ?? "");
		expect(JSON.parse(served?.body ?? "{}").files[0].url).toContain(
			"new-cdn.example.com"
		);
		// Cached while the ETag is unchanged.
		expect(await getManifestJson("etag", second ?? "")).toBe(served);

		await publishPack({ files: moved, key: "etag", name: "Renamed" });
		expect(await getManifestEtag("etag")).not.toBe(second);

		expect(await unpublishPack("etag")).toBe(true);
		expect(await getManifestEtag("etag")).toBeNull();
		expect(await unpublishPack("missing")).toBe(false);
		await deletePack("etag");
	}, 30_000);
});
